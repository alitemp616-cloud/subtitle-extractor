// End-to-end check with a real MCP client:  node test.js <video.mp4>
const assert = require('assert');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');

(async () => {
  const video = process.argv[2];
  assert(video, 'usage: node test.js <video with burned-in subtitles>');
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: 'node', args: [__dirname + '/server.js'] }));
  const call = (name, args, opts) => client.callTool({ name, arguments: args }, undefined, opts);

  assert.strictEqual((await client.listTools()).tools.length, 4);
  assert(JSON.parse((await call('list_ocr_languages', {})).content[0].text).languages.includes('ar-SA'));
  assert((await call('extract_subtitles', { source: '/nope.mp4' })).isError);
  assert.strictEqual((await call('get_preview_frame', { source: video })).content[0].mimeType, 'image/jpeg');

  let last = -1;
  const running = call('extract_subtitles', { source: video }, {
    timeout: 600000,
    onprogress: (p) => { assert(p.progress >= last); last = p.progress; },
  });
  await new Promise((r) => setTimeout(r, 500));
  assert((await call('get_preview_frame', { source: video })).isError, 'a second job should be refused');
  const result = JSON.parse((await running).content[0].text);
  assert(result.entries > 0 && result.srt.includes('-->'));

  const stop = new AbortController();
  const cancelled = call('extract_subtitles', { source: video }, { signal: stop.signal });
  setTimeout(() => stop.abort(), 3000);
  await assert.rejects(cancelled);
  await new Promise((r) => setTimeout(r, 1000));
  assert(!(await call('get_preview_frame', { source: video })).isError, 'server should be free after a cancel');

  console.log('ok:', result.entries, 'entries');
  await client.close();
})().catch((e) => { console.error(e); process.exit(1); });
