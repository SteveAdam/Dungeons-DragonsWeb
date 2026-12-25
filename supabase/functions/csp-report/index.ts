// P7-1: the CSP report endpoint. The logic is in handler.ts.
import { handle } from './handler.ts';

Deno.serve(req => handle(req, { log: line => console.warn(line) }));
