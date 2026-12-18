import { z } from 'zod';
import { auth } from '../../../lib/auth.js';
import { boundedJson,RequestRejected } from '../../../lib/request-security.js';
import {
  AccessDenied, analyzeForUser, completeForUser, createForUser, createWorkspace,
  listWorkspaces, moveForUser, readForUser, reviewForUser, desktopBudget,
} from '../../../lib/access.js';
import { schemas, stages } from '../../../lib/repository.js';

const id = z.string().min(1).max(200);
const entries = {
  companies: schemas.companies.pick({ name: true, industry: true, website: true, status: true, tags: true }),
  contacts: schemas.contacts,
  timeline: schemas.timeline.pick({ companyId: true, type: true, content: true }),
  commitments: schemas.commitments.pick({ companyId: true, description: true, due: true }),
  deals: schemas.deals,
  goals: schemas.goals.pick({ companyId: true, title: true }),
};
const action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('createWorkspace'), name: z.string().trim().min(1).max(200), loadDemo: z.boolean().optional() }),
  z.object({ action: z.literal('create'), workspaceId: id, kind: z.enum(Object.keys(entries)), input: z.record(z.string(), z.unknown()) }),
  z.object({ action: z.literal('complete'), workspaceId: id, id }),
  z.object({ action: z.literal('move'), workspaceId: id, id, stage: z.enum(stages) }),
  z.object({ action: z.literal('analyze'), workspaceId: id, id }),
  z.object({ action: z.literal('review'), workspaceId: id, id, decision: z.enum(['approve', 'reject']), description: z.string().trim().min(1).max(4000).optional(), due: z.string().nullable().optional() })
]);
const response = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (message, status) => response({ message }, status);

async function authenticated(request, run) {
  try {
    const session = await auth().api.getSession({ headers: request.headers, query: { disableCookieCache: true } });
    if (!session || (!session.user.emailVerified && process.env.AUTH_LOCAL_DEVELOPMENT !== 'true')) {
      return fail('Sign in to Kinlo to continue.', 401);
    }
    await desktopBudget(session.user.id,request.method==='POST');
    return await run(session.user);
  } catch (error) {
    if (error instanceof RequestRejected) return fail(error.message,error.status);
    if (error instanceof AccessDenied) return fail(error.message, 403);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return fail('Check the fields and try again.', 400);
    if (error.code === '23503') return fail('The linked record is not available in this workspace.', 400);
    if (error.message === 'Too many requests. Please try again later.') return fail(error.message, 429);
    console.error('Desktop CRM request failed (details redacted)');
    return fail('Kinlo could not complete this request.', 500);
  }
}

export function GET(request) {
  return authenticated(request, async user => {
    const workspaceId = new URL(request.url).searchParams.get('workspace');
    if (workspaceId === null) return response({ name: user.name, workspaces: await listWorkspaces(user.id) });
    const { companies, contacts, timeline, commitments, deals, goals, suggestions, settings, role } =
      await readForUser(user.id, id.parse(workspaceId));
    return response({ companies, contacts, timeline, commitments, deals, goals, suggestions, aiEnabled: settings.ai, role });
  });
}

export function POST(request) {
  // Desktop sends the same canonical Origin as the existing browser client.
  const origin = request.headers.get('origin');
  if (!process.env.BETTER_AUTH_URL || origin !== new URL(process.env.BETTER_AUTH_URL).origin) {
    return fail('Untrusted request origin.', 403);
  }
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return fail('Expected application/json.', 415);
  }
  return authenticated(request, async user => {
    const data = action.parse(await boundedJson(request));
    if (data.action === 'createWorkspace') {
      return response({ id: await createWorkspace(user.id, { name: data.name, loadDemo: data.loadDemo }) }, 201);
    }
    const { workspaceId } = data;
    switch (data.action) {
      case 'create': {
        const input = entries[data.kind].parse(data.input);
        if (data.kind === 'companies' || data.kind === 'commitments') input.owner = user.name;
        if (data.kind === 'timeline') input.author = user.name;
        const record = await createForUser(user.id, workspaceId, data.kind, input);
        return response({ id: record.id }, 201);
      }
      case 'complete': await completeForUser(user.id, workspaceId, data.id); break;
      case 'move': await moveForUser(user.id, workspaceId, data.id, data.stage); break;
      case 'analyze':
        if (!await analyzeForUser(user.id, workspaceId, data.id)) return fail('Analysis is disabled or the note is no longer available.', 409);
        break;
      case 'review':
        if (data.decision === 'approve' && !data.description) return fail('A description is required.', 400);
        if (!await reviewForUser(user.id, workspaceId, data.id, data)) return fail('This suggestion is no longer pending.', 409);
        break;
    }
    return response({ ok: true });
  });
}
