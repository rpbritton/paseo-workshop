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

export const workshopViewSchema = z.object({
  name: z.string(),
  project: z.string(),
  label: z.string(),
  status: z.string(),
  hostname: z.string().optional(),
  host: z
    .object({
      registrationId: z.string(),
      enabled: z.boolean(),
      status: z.string(),
      disabledBy: z.string().optional(),
      mode: z.string().optional(),
    })
    .optional(),
});

export type WorkshopView = z.infer<typeof workshopViewSchema>;

export const listWorkshopsRpc = defineRpc({
  name: "paseo-workshop.list-workshops",
  input: z.object({}),
  output: z.object({
    workshops: z.array(workshopViewSchema),
  }),
});

export const workshopActionRpc = defineRpc({
  name: "paseo-workshop.workshop-action",
  input: z.object({
    project: z.string(),
    name: z.string(),
    action: z.enum(["start", "stop"]),
  }),
  output: z.object({
    ok: z.boolean(),
    message: z.string(),
  }),
});

export const setHostAutoRpc = defineRpc({
  name: "paseo-workshop.set-host-auto",
  input: z.object({
    registrationId: z.string(),
  }),
  output: z.object({
    ok: z.boolean(),
    message: z.string(),
  }),
});

export const setHostEnabledRpc = defineRpc({
  name: "paseo-workshop.set-host-enabled",
  input: z.object({
    registrationId: z.string(),
    enabled: z.boolean(),
  }),
  output: z.object({
    ok: z.boolean(),
    message: z.string(),
  }),
});
