import { acceptedContent, CLIENT_CAPABILITIES_META_KEY, inputRequired, type InputRequiredResult } from "@modelcontextprotocol/server";
import { approveConfirmation, reviewConfirmation } from "@twiggy/db";
import { z } from "zod";
import { ApiError } from "./errors.ts";
import type { Context } from "./operations.ts";

const answer = z.object({ approve: z.boolean() });
const input = z.object({ confirmation_id: z.uuid(), user_approved: z.boolean().default(false), high_value_approved: z.boolean().default(false) });
type Request = { envelope?: object; inputResponses?: Record<string, unknown> };

/** Whether the person's app says it can show them a question from the server. An empty object means forms. */
function canAsk({ envelope }: Request): boolean {
  const { elicitation } = ((envelope as Record<string, unknown> | undefined)?.[CLIENT_CAPABILITIES_META_KEY] ?? {}) as { elicitation?: object };
  return elicitation !== undefined && ("form" in elicitation || Object.keys(elicitation).length === 0);
}

const rupees = (paise: number) => `Rs ${(paise / 100).toLocaleString("en-IN")}`;

/**
 * How an outside MCP client's user approves an order (TD-43). Returns a question
 * for the person, or nothing once the approval is saved and place_order can run.
 *
 * The question goes from this server to the person's app, not to the model, and
 * its text comes from the saved preview. The tool's own flags are a model's
 * claim. They count only for test accounts, which have no person behind them.
 * An app can still lie about its user: no server can rule that out.
 */
export async function approvalQuestion(context: Context, args: unknown, request: Request): Promise<InputRequiredResult | undefined> {
  const { db, account } = context;
  const { confirmation_id: confirmationId, ...claims } = input.parse(args);
  const { userId } = account;
  let review = await reviewConfirmation(db, userId, confirmationId);
  if (!review) return;
  const save = (highValue: boolean) => approveConfirmation(db, { userId, confirmationId, via: "mcp_client", highValue });

  if (!canAsk(request)) {
    if (!review.needsApproval && !review.needsHighValueApproval) return;
    if (account.accountKind !== "evaluator") {
      throw new ApiError(409, "approval_not_possible", "This app cannot ask its user to approve an order. Approve it in the Twiggy Genie web app, then call place_order again.");
    }
    if (claims.user_approved) await save(claims.high_value_approved);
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
