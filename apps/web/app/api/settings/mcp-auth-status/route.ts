import { isManagedLanWebRequest, isMcpClientAuthRequired } from '@/lib/mcp/auth';
import { modelErrorReporter } from '@/lib/chat/model-error-log';
import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const report = modelErrorReporter(request, 'settings');
  const managed = isManagedLanWebRequest(request);
  const openAiConfigured = Boolean(process.env.OPENAI_API_KEY?.trim());
  if (!openAiConfigured) await report('missing_model_key', 200);
  return NextResponse.json({
    authRequired: !managed && isMcpClientAuthRequired(),
    managed,
    openAiConfigured,
  });
}
