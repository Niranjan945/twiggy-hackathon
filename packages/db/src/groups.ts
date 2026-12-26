import { randomBytes } from "node:crypto";
import { safetyProblem, type SafetyProfile } from "@twiggy/core/policy";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Account } from "./accounts.ts";
import { addToCart } from "./carts.ts";
import { getMenu } from "./catalogue.ts";
import type { Db } from "./dataset.ts";
import { OrderingError } from "./orders.ts";
import * as schema from "./schema.ts";

/**
 * A group order: friends open a shared link and choose dishes from one restaurant, then the person who started it puts
 * everything into their own cart (TD-70). From there it is a normal order: preview, budget and one yes, by one person.
 * The code in the link is a secret of 96 random bits. Whoever has the link may join.
 */
const OPEN_HOURS = 3;
const MAX_PEOPLE = 20;
/** The most of one dish that a cart can hold. */
const MAX_OF_ONE = 50;

const { groupOrder, groupMember, groupPick } = schema;

async function findGroup(db: Db, code: string, lock = false) {
  const query = db.select({
    id: groupOrder.id, code: groupOrder.code, hostId: groupOrder.hostId, restaurantId: groupOrder.restaurantId, expiresAt: groupOrder.expiresAt,
    open: sql<boolean>`${groupOrder.closedAt} is null and ${groupOrder.expiresAt} > now()`,
  }).from(groupOrder).where(eq(groupOrder.code, code));
  const [group] = await (lock ? query.for("update") : query);
  if (!group) throw new OrderingError("group_not_found");
  return group;
}

const isMember = async (db: Db, groupId: string, userId: string) =>
  (await db.select({ name: groupMember.name }).from(groupMember).where(and(eq(groupMember.groupId, groupId), eq(groupMember.userId, userId)))).length > 0;

/** Starting a new group closes the host's earlier one, so there is never a doubt which one is meant. */
export async function startGroup(db: Db, account: Account, input: { restaurantId: string; name: string }) {
  const [seller] = await db.select().from(schema.restaurant).where(eq(schema.restaurant.id, input.restaurantId));
  if (!seller) throw new OrderingError("restaurant_not_found");
  if (seller.city !== account.city) throw new OrderingError("wrong_city", { restaurantCity: seller.city, yourCity: account.city });
  if (!seller.isOpen) throw new OrderingError("restaurant_closed", { restaurant: seller.name });
  const code = await db.transaction(async (tx) => {
    const mine = and(eq(groupOrder.hostId, account.userId), isNull(groupOrder.closedAt));
    await tx.update(groupOrder).set({ closedAt: sql`now()` }).where(mine);
    const [group] = await tx.insert(groupOrder).values({
      code: randomBytes(12).toString("base64url"), hostId: account.userId, restaurantId: seller.id, expiresAt: sql`now() + make_interval(hours => ${OPEN_HOURS})`,
    }).onConflictDoNothing().returning();
    // A double click: the other request has just started one, and its link is as good.
    if (!group) return (await tx.select({ code: groupOrder.code }).from(groupOrder).where(mine))[0]?.code;
    await tx.insert(groupMember).values({ groupId: group.id, userId: account.userId, name: input.name });
    return group.code;
  });
  if (!code) throw new OrderingError("group_not_found");
  return viewGroup(db, account, code);
}

/** What someone with the link sees before saying who they are. */
export async function readInvite(db: Db, code: string) {
  const group = await findGroup(db, code);
  const [found] = await db.select({ restaurant: schema.restaurant.name, city: schema.restaurant.city, host: groupMember.name }).from(schema.restaurant)
    .innerJoin(groupMember, and(eq(groupMember.groupId, group.id), eq(groupMember.userId, group.hostId))).where(eq(schema.restaurant.id, group.restaurantId));
  return { ...found!, open: group.open };
}

export async function joinGroup(db: Db, account: Account, code: string, name: string) {
  await db.transaction(async (tx) => {
    const group = await findGroup(tx, code, true);
    if (!group.open) throw new OrderingError("group_closed");
    if (!await isMember(tx, group.id, account.userId)) {
      const [people] = await tx.select({ count: sql<number>`count(*)::int` }).from(groupMember).where(eq(groupMember.groupId, group.id));
      if (people!.count >= MAX_PEOPLE) throw new OrderingError("group_full");
    }
    await tx.insert(groupMember).values({ groupId: group.id, userId: account.userId, name }).onConflictDoUpdate({ target: [groupMember.groupId, groupMember.userId], set: { name } });
  });
  return viewGroup(db, account, code);
}

/** Who chose what. People are shown by the name they gave, never by an account. */
export async function viewGroup(db: Db, account: Account, code: string) {
  const group = await findGroup(db, code);
  if (!await isMember(db, group.id, account.userId)) throw new OrderingError("group_not_joined");
  const { dish, restaurant } = schema;
  const [[seller], members, picks] = await Promise.all([
    db.select({ restaurantId: restaurant.id, name: restaurant.name, isOpen: restaurant.isOpen }).from(restaurant).where(eq(restaurant.id, group.restaurantId)),
    db.select({ userId: groupMember.userId, name: groupMember.name }).from(groupMember).where(eq(groupMember.groupId, group.id)).orderBy(asc(groupMember.joinedAt), asc(groupMember.userId)),
    db.select({ userId: groupPick.userId, dishId: dish.id, name: dish.name, pricePaise: dish.pricePaise, quantity: groupPick.quantity }).from(groupPick)
      .innerJoin(dish, eq(dish.id, groupPick.dishId)).where(eq(groupPick.groupId, group.id)).orderBy(asc(dish.id)),
  ]);
  const people = members.map(({ userId, name }) => {
    const items = picks.filter((p) => p.userId === userId).map(({ dishId, name: dishName, pricePaise, quantity }) => ({ dishId, name: dishName, quantity, linePricePaise: pricePaise * quantity }));
    return { name, isYou: userId === account.userId, isHost: userId === group.hostId, items, subtotalPaise: items.reduce((sum, i) => sum + i.linePricePaise, 0) };
  });
  return {
    code: group.code, open: group.open, expiresAt: group.expiresAt.toISOString(), restaurant: seller!, youAreHost: group.hostId === account.userId,
    people, subtotalPaise: people.reduce((sum, p) => sum + p.subtotalPaise, 0),
  };
}

const rulesOf = async (db: Db, userId: string): Promise<SafetyProfile> =>
  (await db.select({ diet: schema.profile.diet, allergens: schema.profile.allergens }).from(schema.profile).where(eq(schema.profile.userId, userId)))[0]!;

/** The menu that fits this person and the host: the host's cart refuses anything else. Whose rule hides a dish stays private. */
export async function groupMenu(db: Db, account: Account, code: string) {
  const group = await findGroup(db, code);
  if (!await isMember(db, group.id, account.userId)) throw new OrderingError("group_not_joined");
  const [menu, host] = await Promise.all([getMenu(db, account, group.restaurantId), rulesOf(db, group.hostId)]);
  const dishes = menu.dishes.filter((d) => !safetyProblem(host, { ...d, allergens: d.listedAllergens }));
  return { ...menu, dishes, hiddenForDietOrAllergens: menu.hiddenForDietOrAllergens + menu.dishes.length - dishes.length };
}

/** Sets how many of a dish this person wants. 0 removes it, which always works while the group is open. */
export async function pickDish(db: Db, account: Account, code: string, input: { dishId: string; quantity: number }) {
  const { dishId, quantity } = input;
  await db.transaction(async (tx) => {
    // Locked, so that nothing changes while the host takes everything over.
    const group = await findGroup(tx, code, true);
    if (!await isMember(tx, group.id, account.userId)) throw new OrderingError("group_not_joined");
    if (!group.open) throw new OrderingError("group_closed");
    if (quantity === 0) {
      await tx.delete(groupPick).where(and(eq(groupPick.groupId, group.id), eq(groupPick.userId, account.userId), eq(groupPick.dishId, dishId)));
      return;
    }
    const [dish] = await tx.select().from(schema.dish).where(and(eq(schema.dish.id, dishId), eq(schema.dish.restaurantId, group.restaurantId)));
    if (!dish) throw new OrderingError("dish_not_found");
    const problem = safetyProblem(account, dish);
    if (problem) throw new OrderingError("unsafe_dish", { dish: dish.name, ...problem });
    if (safetyProblem(await rulesOf(tx, group.hostId), dish)) throw new OrderingError("not_for_group", { dish: dish.name });
    const [others] = await tx.select({ count: sql<number>`coalesce(sum(${groupPick.quantity}), 0)::int` }).from(groupPick)
      .where(and(eq(groupPick.groupId, group.id), eq(groupPick.dishId, dishId), sql`${groupPick.userId} <> ${account.userId}`));
    if (!Number.isInteger(quantity) || quantity < 0 || others!.count + quantity > MAX_OF_ONE) throw new OrderingError("invalid_quantity");
    await tx.insert(groupPick).values({ groupId: group.id, userId: account.userId, dishId, restaurantId: group.restaurantId, quantity })
      .onConflictDoUpdate({ target: [groupPick.groupId, groupPick.userId, groupPick.dishId], set: { quantity } });
  });
  return viewGroup(db, account, code);
}

/**
 * The host takes everything over: their cart is replaced by what everyone chose, and the group closes. All or nothing.
 * It places no order. addToCart checks every dish once more against the host's rules, city and the restaurant.
 */
export async function takeOverGroup(db: Db, account: Account, code: string) {
  return db.transaction(async (tx) => {
    const group = await findGroup(tx, code, true);
    if (group.hostId !== account.userId) throw new OrderingError("group_not_host");
    if (!group.open) throw new OrderingError("group_closed");
    const wanted = await tx.select({ dishId: groupPick.dishId, quantity: sql<number>`sum(${groupPick.quantity})::int` }).from(groupPick)
      .where(eq(groupPick.groupId, group.id)).groupBy(groupPick.dishId).orderBy(asc(groupPick.dishId));
    let cart: Awaited<ReturnType<typeof addToCart>> | undefined;
    for (const line of wanted) cart = await addToCart(tx, account, { ...line, increase: false, replaceCart: cart === undefined });
    if (!cart) throw new OrderingError("group_empty");
    await tx.update(groupOrder).set({ closedAt: sql`now()` }).where(eq(groupOrder.id, group.id));
    return cart;
  });
}
