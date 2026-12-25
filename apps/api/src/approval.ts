import { acceptedContent, CLIENT_CAPABILITIES_META_KEY, inputRequired, type InputRequiredResult } from "@modelcontextprotocol/server";
import { approveConfirmation, approvedBefore, reviewConfirmation } from "@twiggy/db";
import { z } from "zod";
import { ApiError } from "./errors.ts";
import type { Context } from "./operations.ts";

const answer = z.object({ approve: z.boolean() });
const input = z.object({ confirmation_id: z.uuid() });
type Request = { envelope?: object; inputResponses?: Record<string, unknown> };

/** Whether the person's app says it can show them a question from the server. An empty object means forms. */
function canAsk({ envelope }: Request): boolean {
  const { elicitation } = ((envelope as Record<string, unknown> | undefined)?.[CLIENT_CAPABILITIES_META_KEY] ?? {}) as { elicitation?: object };
  return elicitation !== undefined && ("form" in elicitation || Object.keys(elicitation).length === 0);
}

const rupees = (paise: number) => `Rs ${(paise / 100).toLocaleString("en-IN")}`;

/**
 * place_order over MCP (TD-43, TD-53). The official contract is the confirmation ID: a valid, unexpired one from
 * preview_order is needed and is enough. Returns a question for the person, or nothing once place_order can run.
 *
 * An app that can show questions gets one, with text from the saved preview. The others are trusted to have asked,
 * as the contract expects: no server can see the person behind them. There is no "approved" argument, because a
 * model could fill it in by itself. Above Rs 2,000 such an app needs a second preview, made after the first try.
 */
export async function approvalQuestion(context: Context, args: unknown, request: Request): Promise<InputRequiredResult | undefined> {
  const { db, account: { userId } } = context;
  const { confirmation_id: confirmationId } = input.parse(args);
  let review = await reviewConfirmation(db, userId, confirmationId);
  if (!review) return;
  const save = (highValue: boolean) => approveConfirmation(db, { userId, confirmationId, via: "mcp_client", highValue });

  if (!canAsk(request)) {
    // Without the second approval, placeOrder refuses with high_value_not_approved, which says what to do.
    if (review.needsApproval || review.needsHighValueApproval) await save(review.needsHighValueApproval && await approvedBefore(db, userId, confirmationId));
    return;
  }

  // Each answer belongs to one question about one confirmation.
  const steps = [
    { key: `approve:${confirmationId}`, highValue: false, needed: () => review!.needsApproval, title: "Yes, place this order" },
    { key: `approve-high-value:${confirmationId}`, highValue: true, needed: () => review!.needsHighValueApproval, title: `Yes, spend ${rupees(review.payablePaise)}` },
  ];
  for (const step of steps) {
    if (!step.needed()) continue;
    if (request.inputResponses?.[step.key] === undefined) {
      const { items, restaurant, payablePaise, deliveryAddress } = review;
      const message = step.highValue
        ? `This order is above Rs 2,000. Do you really want to spend ${rupees(payablePaise)}?`
        : `Approve this order?\n${restaurant}\n${items.map((i) => `${i.quantity} x ${i.name}: ${rupees(i.unitPricePaise * i.quantity)}`).join("\n")}\nTotal: ${rupees(payablePaise)}\nTo: ${deliveryAddress}`;
      return inputRequired({ inputRequests: { [step.key]: inputRequired.elicit({ message, requestedSchema: z.object({ approve: z.boolean().describe(step.title) }) }) } });
    }
    if (acceptedContent(request.inputResponses, step.key, answer)?.approve !== true) {
      throw new ApiError(409, "declined", "The user did not approve this order. Nothing was ordered. Do not ask again unless they want to.");
    }
    await save(step.highValue);
    // An expired preview cannot be approved: placeOrder then explains why.
    review = (await reviewConfirmation(db, userId, confirmationId))!;
  }
}
