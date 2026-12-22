// Server only. Asks a person before the AI agent does something risky. Needs: npm install @lumoauth/agent
import { LumoAgent, LumoAuthApprovalNotDeliveredError } from "@lumoauth/agent";

// Reads LUMOAUTH_URL, LUMOAUTH_ORG_ID, AGENT_CLIENT_ID and AGENT_CLIENT_SECRET.
let agent: LumoAgent | undefined;

export type ApprovalRequest = {
  /** Unique for this action. A repeated call with the same ID is the same request. */
  taskId: string;
  /** The text that the person reads. Build it from the values that the action will really use. */
  reason: string;
  /** Email address of the person who must agree. Take it from the verified session, never from the model. */
  approver: string;
  impact?: "low" | "medium" | "high" | "critical";
};

export type Approval = { approved: true } | { approved: false; why: string };

/** Only `approved: true` allows the action. Every error counts as "do not run". */
export async function askForApproval({ taskId, reason, approver, impact = "high" }: ApprovalRequest): Promise<Approval> {
  try {
    agent ??= new LumoAgent();
    const { status } = await agent.approvals.require({
      taskId,
      reason,
      onBehalfOf: approver,
      impact,
      // A synchronous Netlify Function has 60 seconds. Use a background function to wait longer.
      timeoutMs: 45_000,
    });
    return status === "approved" ? { approved: true } : { approved: false, why: `The request is ${status}.` };
  } catch (error) {
    if (error instanceof LumoAuthApprovalNotDeliveredError) {
      return { approved: false, why: "This person has not set up the LumoAuth app on a phone." };
    }
    console.error("Approval failed", error);
    return { approved: false, why: "The approval service did not answer." };
  }
}
