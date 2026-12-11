// Supabase edge function entry point. Settings come from the function's secrets (see README).
import { createHandler } from "./handler.ts";

Deno.serve(createHandler(Deno.env));
