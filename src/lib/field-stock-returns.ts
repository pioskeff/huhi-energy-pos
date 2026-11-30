import { z } from "zod";

export const returnLineSchema = z.object({
  productId: z.string(),
  label: z.string(),
  issued: z.number().int(),
  expectedFull: z.number().int(),
  expectedEmpty: z.number().int(),
  countedFull: z.number().int(),
  countedEmpty: z.number().int(),
});

export const returnLinesSchema = z.array(returnLineSchema);
export type FieldReturnLine = z.infer<typeof returnLineSchema>;
