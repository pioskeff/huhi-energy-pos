import { z } from "zod";

export const BUSINESS_SETTINGS_ID = 1;
export const MAX_DISCOUNT_MINIMUM_CYLINDERS = 4950;

export const businessSettingsSchema = z.strictObject({
  version: z.number().int().min(0).max(2_147_483_646),
  businessName: z.string().trim().min(1).max(120),
  receiptContact: z.string().trim().max(120),
  receiptAddress: z.string().trim().max(200),
  paybillNumber: z.string().trim().max(20).regex(/^\d*$/),
  paybillAccount: z.string().trim().max(120),
  cashDepositDestination: z.string().trim().max(120),
  discountMinimumCylinders: z.number().int().min(1).max(MAX_DISCOUNT_MINIMUM_CYLINDERS).nullable().optional(),
});

export type BusinessSettingsFormValues = z.infer<typeof businessSettingsSchema>;
