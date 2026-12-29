import { z } from "zod";
import { refusalReasons } from "@/server/booking/answers";

export const sampleDetailsOptions = z.object({
  /** ?who=in: signed in already. */
  who: z.enum(["guest", "in"]).catch("guest"),
  /** ?login=0: the account has a PC login, so that block is not there. */
  login: z.literal("0").optional().catch(undefined),
  /** ?wa=1: WhatsApp codes are switched on. */
  wa: z.literal("1").optional().catch(undefined),
  /** What opening the screen is told. */
  hold: z
    .enum([...refusalReasons, "cookies_needed"])
    .optional()
    .catch(undefined),
  /** 0: the request's page can't be reached, as when the connection went after the answer. */
  reach: z.literal("0").optional().catch(undefined),
  /** What Confirm gets back; `slow` never answers. */
  answer: z
    .enum([
      "sent",
      "slow",
      "invalid_details",
      "too_many_requests",
      "unavailable",
      ...refusalReasons,
      "cookies_needed",
    ])
    .catch("sent"),
  named: z
    .string()
    .catch("")
    .transform((text) => text.split(",").filter(Boolean)),
  state: z.enum(["loading"]).optional().catch(undefined),
});

export type SampleDetailsOptions = z.output<typeof sampleDetailsOptions>;

export const sampleSignedIn = {
  id: "00000000-0000-4000-8000-000000000001",
  label: "rami.k@gmail.com",
  name: "رامي خوري",
  phone: "+970599123456",
};
