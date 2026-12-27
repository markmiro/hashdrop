/** The repo's own checking script, so the docs can offer it without a second copy. */
import script from "../../../../tools/check-drop.py?raw";
export const GET = () => new Response(script);
