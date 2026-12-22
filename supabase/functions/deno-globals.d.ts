// Minimal ambient declarations so the Edge Function sources can be typechecked with the
// repo's TypeScript. Supabase's Deno runtime provides the real implementations.
declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};
