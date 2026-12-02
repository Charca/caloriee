import { z } from "zod";
import { categories, dateSchema } from "./index";
export const imageSchema = z
  .string()
  .max(7_000_000)
  .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/);
export const submitMessageSchema = z.object({
  clientMessageId: z.uuid(),
  message: z.string().trim().min(1).max(4000),
  date: dateSchema,
  category: z.enum(categories),
  image: imageSchema.optional(),
});
export type SubmitMessage = z.infer<typeof submitMessageSchema>;
export type ChatPart =
  | { type: "text"; text: string }
  | { type: "image"; attachmentId: string }
  | { type: "meal"; mealId: string };
export type ChatMessage = {
  id: string;
  sequence: number;
  role: "user" | "assistant";
  parts: ChatPart[];
  createdAt: string;
};
export type Conversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};
export type AgentRun = {
  id: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  error: string | null;
  partialText: string;
  changedDiary: boolean;
  createdAt: string;
  stepCount: number;
  progress?: string;
};
export type ConversationDetail = Conversation & {
  meals: Record<string, import("./index").Meal | null>;
  messages: ChatMessage[];
  runs: AgentRun[];
  hasMore: boolean;
};
