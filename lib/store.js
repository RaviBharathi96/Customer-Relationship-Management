import { requestContext } from './session.js';
import { readForUser } from './access.js';

export async function readData() {
  const context=await requestContext();
  const data=await readForUser(context.user.id,context.workspaceId);
  return {...data,user:context.user,workspaceId:context.workspaceId,workspaces:context.workspaces};
}
