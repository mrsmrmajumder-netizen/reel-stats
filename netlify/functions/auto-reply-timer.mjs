// Runs every 2 minutes on the live site. Does nothing unless the owner has turned automatic
// replies on. When it is off or nobody is waiting it stops at once, to save Netlify credits.

import { sendReply } from "../auto-reply.mjs";

export default async () => { console.log("auto reply:", await sendReply()); };

export const config = { schedule: "*/2 * * * *" };
