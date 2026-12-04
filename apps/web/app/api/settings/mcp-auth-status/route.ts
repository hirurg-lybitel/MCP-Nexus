import { isManagedLanWebRequest, isMcpClientAuthRequired } from '@/lib/mcp/auth';
import { NextResponse } from 'next/server';

export async function GET(request: Request) {
  const managed = isManagedLanWebRequest(request);
  return NextResponse.json({
    authRequired: !managed && isMcpClientAuthRequired(),
    managed,
    managedOpenAi: managed && Boolean(process.env.OPENAI_API_KEY?.trim()),
  });
}
