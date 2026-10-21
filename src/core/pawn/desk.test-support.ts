import {
  capturePawnCommand,
  createPawnContract,
  initialPawnState,
  pawnAddDays,
  planPawnAction,
  type PawnCommand,
  type PawnDraft,
  type PawnOperation,
  type PawnState,
} from "./desk";
export const pawnFixtureId = "11111111-1111-4111-8111-111111111111";
export const pawnFixtureActor = "22222222-2222-4222-8222-222222222222";
export const pawnFixtureDraft: PawnDraft = {
  customer: { name: "စမ်းသပ် ဖောက်သည်", address: "စမ်းသပ် ရွာ", phone: null },
  description: "TEST customer ring",
  location: "TEST pouch A",
  purityId: "15-pae",
  principal: "1000000",
  measurements: {
    gross: null,
    stone: null,
    netGold: {
      unit: "traditional",
      components: { kyattha: "0", pae: "1", yway: "3" },
    },
  },
};
export function pawnFixtureCommand(
  operation: PawnOperation = "create",
  day = 0,
  revision = "0",
  amount = "1000000",
  patch: Partial<PawnCommand> = {},
): PawnCommand {
  return capturePawnCommand({
    retryId: "33333333-3333-4333-8333-333333333333",
    contractId: pawnFixtureId,
    operation,
    expectedRevision: revision,
    date: pawnAddDays("2026-01-01", day),
    draft: operation === "create" ? pawnFixtureDraft : null,
    payment:
      operation === "return"
        ? null
        : {
            cash: amount,
            tender: amount,
            mmqr: "0",
            bank: "0",
            electronicVerified: false,
          },
    principalIntent: "0",
    settleInterest: true,
    originalTicketVerified: operation === "return",
    customerVerified: operation === "return",
    ...patch,
  });
}
export function pawnFixtureState(principal = "1000000"): PawnState {
  const draft = { ...pawnFixtureDraft, principal };
  const contract = createPawnContract(draft, {
    id: pawnFixtureId,
    reference: "PAWN-000001",
    counter: "1",
    branchId: pawnFixtureActor,
    actorId: pawnFixtureActor,
    deviceId: pawnFixtureActor,
    atUtc: "2026-01-01T05:00:00Z",
  });
  return planPawnAction(
    initialPawnState(contract),
    pawnFixtureCommand("create", 0, "0", principal, { draft }),
    "2026-01-01T05:00:00Z",
  ).state;
}
export const pawnFixtureAt = (day: number) =>
  pawnAddDays("2026-01-01", day) + "T05:00:00Z";
