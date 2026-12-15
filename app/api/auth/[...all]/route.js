import { auth } from '../../../../lib/auth.js';
export const dynamic='force-dynamic';
async function handler(request) { return auth().handler(request); }
export { handler as GET, handler as POST };
