import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const syncNowRpc = defineRpc({
  name: "paseo-workshop.sync-now",
  input: z.object({}),
  output: z.object({
    ok: z.boolean(),
    message: z.string(),
  }),
});
