import { requestContext } from '../../../../lib/session.js';
import { exportForUser,AccessDenied } from '../../../../lib/access.js';
export const dynamic='force-dynamic';
export async function GET() {
 try {
  const {user,workspaceId}=await requestContext();
  const data=await exportForUser(user.id,workspaceId);
  return Response.json(data,{headers:{'Cache-Control':'private, no-store','Content-Disposition':'attachment; filename="kinlo-workspace.json"','X-Content-Type-Options':'nosniff'}});
 } catch(error) {
  // Preserve the framework authentication redirect, without exposing DB details.
  if(error?.digest?.startsWith('NEXT_REDIRECT')) throw error;
  return Response.json({error:'Export unavailable.'},{status:error instanceof AccessDenied?403:400,headers:{'Cache-Control':'no-store'}});
 }
}
