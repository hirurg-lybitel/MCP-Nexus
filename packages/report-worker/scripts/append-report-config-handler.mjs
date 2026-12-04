import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { MCP_FUNCTION_IDS } from './namespace-ids.mjs';

const require = createRequire(new URL('../../db-firebird/package.json', import.meta.url));
const { createNativeClient, getDefaultLibraryFilename } = require('node-firebird-driver-native');

const handlerId = 949805524;
const registrationId = 949805525;
const handlerName = 'mcp_run_report_config_v2';
const registrationName = 'mcp_report_config_handlers_v2';
const token = process.env.GEDEMIN_WORKER_TOKEN?.trim() || process.env.MCP_API_KEY?.trim();
const { NODE_FB_HOST, NODE_FB_PORT, NODE_FB_DB, ISC_USER, ISC_PASSWORD } = process.env;
if (!token || !NODE_FB_HOST || !NODE_FB_PORT || !NODE_FB_DB || !ISC_USER || !ISC_PASSWORD) {
  throw new Error('Load the worker token and the Firebird deployment connection from .env');
}

const hex = (text) => `x'${Buffer.from(text, 'utf8').toString('hex')}'`;
const handler = readFileSync(new URL('../namespace/scripts/mcp_run_report_config.vbs', import.meta.url), 'utf8')
  .replaceAll('mcp_run_report_config', handlerName)
  .replaceAll('{{MCP_WORKER_TOKEN}}', () => token.replaceAll('"', '""'));
const registration = `'${'#'}include ${handlerName}\r\nOption Explicit\r\nPublic ${registrationName}\r\n` +
  `Sub ${registrationName}_Initialize\r\n  Set ${registrationName} = Nothing\r\n` +
  `  Call WebServerControl.RegisterOnGetEvent(nil, "/mcp/run_report_config_v2", "${handlerName}")\r\nEnd Sub\r\n` +
  `Sub ${registrationName}_Terminate\r\n  Set ${registrationName} = Nothing\r\nEnd Sub\r\n`;

const client = createNativeClient(getDefaultLibraryFilename());
const db = await client.connect(`${NODE_FB_HOST}/${NODE_FB_PORT}:${NODE_FB_DB}`, {
  username: ISC_USER,
  password: ISC_PASSWORD,
});
const tx = await db.startTransaction();
async function select(sql) {
  const rows = await db.executeQuery(tx, sql);
  try { return await rows.fetchAsObject(); } finally { await rows.close(); }
}

try {
  const existing = await select(`SELECT id, name FROM gd_function WHERE id IN (${handlerId}, ${registrationId})
    OR UPPER(name) IN ('${handlerName.toUpperCase()}', '${registrationName.toUpperCase()}')`);
  if (existing.length > 0) {
    throw new Error('A handler version already occupies the new names or IDs');
  }
  const templates = await select(`SELECT id FROM gd_function WHERE id IN (${MCP_FUNCTION_IDS.runReportConfig}, ${MCP_FUNCTION_IDS.jsonEscape})`);
  if (templates.length !== 2) throw new Error('Install the original worker namespace first');

  await db.execute(tx, `INSERT INTO gd_function
    (id, module, language, name, script, displayscript, modulecode, publicfunction, enteredparams,
      inheritedrule, usedebuginfo, afull, aview, achag)
    SELECT ${handlerId}, 'UNKNOWN', language, '${handlerName}', ${hex(handler)}, '${handlerName.toUpperCase()}',
      modulecode, publicfunction, enteredparams, inheritedrule, usedebuginfo, afull, aview, achag
    FROM gd_function WHERE id = ${MCP_FUNCTION_IDS.runReportConfig}`);
  await db.execute(tx, `INSERT INTO gd_function
    (id, module, language, name, script, displayscript, modulecode, publicfunction, enteredparams,
      inheritedrule, usedebuginfo, afull, aview, achag)
    VALUES (${registrationId}, 'GLOBALOBJECT', 'VBScript', '${registrationName}', ${hex(registration)},
      ${hex(`${registrationName.toUpperCase()}_INITIALIZE\r\n${registrationName.toUpperCase()}_TERMINATE\r\n`)},
      1010001, 1, NULL, 0, 0, -1, -1, -1)`);
  await db.execute(tx, `INSERT INTO rp_additionalfunction (mainfunctionkey, addfunctionkey) VALUES (${handlerId}, ${MCP_FUNCTION_IDS.jsonEscape})`);
  await db.execute(tx, `INSERT INTO rp_additionalfunction (mainfunctionkey, addfunctionkey) VALUES (${registrationId}, ${handlerId})`);
  await tx.commit();
  console.log('Added the saved report handler v2 and its registration. Restart the worker to load them.');
} catch (error) {
  console.error('Could not append the saved report handler:', String(error.message).replaceAll(token, '[redacted]'));
  process.exitCode = 1;
} finally {
  if (tx.isValid) await tx.rollback();
  await db.disconnect();
  await client.dispose();
}
