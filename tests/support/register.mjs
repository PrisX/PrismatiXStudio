// Registers the module-resolution hook (loader.mjs) for `node --test`; the
// test scripts load it with `--import ./tests/support/register.mjs`.
import {register} from "node:module";

register("./loader.mjs", import.meta.url);
