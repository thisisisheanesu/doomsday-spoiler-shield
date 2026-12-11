// Local smoke server for the built function (no Supabase needed): 127.0.0.1:8787 only.
//   tools/edge/.bin/deno run --allow-read --allow-env --allow-net=127.0.0.1:8787 tools/edge/serve_local.ts
import { createHandler } from "./supabase/functions/spoiler-check/handler.ts";

Deno.serve({ hostname: "127.0.0.1", port: 8787 }, createHandler(Deno.env));
