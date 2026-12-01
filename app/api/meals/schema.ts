import { z } from "zod";

export const ItemSchema = z.object({
  name: z.string().trim().min(1).max(32),
  grams: z.number().int().min(1).max(3000),
  kcalPer100g: z.number().min(0).max(900),
  proteinPer100g: z.number().min(0).max(100).default(0),
  carbPer100g: z.number().min(0).max(100).default(0),
  fatPer100g: z.number().min(0).max(100).default(0),
  source: z.enum(["ai", "dish", "manual", "food"]),
  dishId: z.number().int().positive().nullable().default(null),
  foodId: z.string().trim().min(1).max(40).nullable().optional(),
  basis: z.enum(["dish", "food", "compose", "web", "model", "manual"]).nullable().optional(),
  gramsBasis: z.string().trim().max(64).nullable().optional(),
  edited: z.boolean().default(false),
  pickedFromLibrary: z.boolean().default(false),
});
export const ItemsSchema = z.array(ItemSchema).min(1).max(20);
