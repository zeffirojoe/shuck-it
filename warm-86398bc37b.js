// Graphics cards have to compile a game's shaders before it can draw, and Godot does that one at a time, which takes
// over ten seconds on Windows. Browsers can compile many at once, so this compiles the ones listed in shaders.json
// (written by tests/shaders.mjs) while the game downloads, and hands each over when Godot asks for it.
// Anything that isn't in the list, or doesn't match, is compiled the normal way.
const ATTRS = { alpha: false, depth: true, stencil: false, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: 'default', failIfMajorPerformanceCaveat: false, desynchronized: false };
const TAKES_PROGRAM = ['useProgram', 'getProgramInfoLog', 'getUniformLocation', 'getAttribLocation', 'getActiveUniform', 'getActiveAttrib', 'getActiveUniforms', 'getUniformIndices', 'getActiveUniformBlockParameter', 'getActiveUniformBlockName', 'getUniformBlockIndex', 'uniformBlockBinding', 'getTransformFeedbackVarying', 'getUniform', 'getFragDataLocation', 'getProgramParameter', 'validateProgram'];
const keyOf = (v, f, a, t) => JSON.stringify([a, t]) + '\0' + v + '\0' + f;

export async function warm(canvas, url) {
  const gl = canvas.getContext('webgl2', ATTRS), par = gl?.getExtension('KHR_parallel_shader_compile');
  if (!par) return;
  const list = await fetch(url).then(r => r.ok ? r.json() : null).catch(() => null);
  if (!list) return;
  for (const e of gl.getSupportedExtensions()) gl.getExtension(e);
  const text = runs => runs.map(([from, n]) => list.lines.slice(from, from + n).join('\n')).join('\n');
  const sources = list.sources.map(text), known = new Set(sources), ready = new Map(), first = [];
  for (const { v, f, a, t, s } of list.programs) {
    const p = gl.createProgram();
    for (const [kind, src] of [[gl.VERTEX_SHADER, sources[v]], [gl.FRAGMENT_SHADER, sources[f]]]) { const sh = gl.createShader(kind); gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(p, sh); gl.deleteShader(sh); }
    for (const [i, n] of a) gl.bindAttribLocation(p, i, n);
    if (t) gl.transformFeedbackVaryings(p, ...t);
    gl.linkProgram(p);
    const k = keyOf(sources[v], sources[f], a, t);
    ready.has(k) ? ready.get(k).push(p) : ready.set(k, [p]);
    if (s) first.push(p);
  }
  handOver(gl, known, ready);
  for (const until = performance.now() + 20000; performance.now() < until && !gl.isContextLost() && !first.every(p => gl.getProgramParameter.call(gl, p, par.COMPLETION_STATUS_KHR));) await new Promise(r => setTimeout(r, 30));
}

function handOver(gl, known, ready) {
  const g = WebGL2RenderingContext.prototype, compile = s => { if (s.waiting) { s.waiting = false; g.shaderSource.call(gl, s, s.text); g.compileShader.call(gl, s); } };
  gl.shaderSource = (s, src) => { s.text = src; if (!known.has(src)) g.shaderSource.call(gl, s, src); };
  gl.compileShader = s => { if (known.has(s.text)) s.waiting = true; else g.compileShader.call(gl, s); };
  gl.getShaderParameter = (s, n) => s.waiting && n === gl.COMPILE_STATUS ? true : g.getShaderParameter.call(gl, s, n);
  gl.getShaderInfoLog = s => s.waiting ? '' : g.getShaderInfoLog.call(gl, s);
  gl.attachShader = (p, s) => { (p.parts ??= []).push(s); };
  gl.bindAttribLocation = (p, i, n) => { (p.names ??= []).push([i, n]); g.bindAttribLocation.call(gl, p, i, n); };
  gl.transformFeedbackVaryings = (p, v, m) => { p.feedback = [v, m]; g.transformFeedbackVaryings.call(gl, p, v, m); };
  gl.linkProgram = p => {
    const parts = p.parts ?? [], of = kind => parts.find(s => g.getShaderParameter.call(gl, s, gl.SHADER_TYPE) === kind)?.text;
    const made = ready.get(keyOf(of(gl.VERTEX_SHADER), of(gl.FRAGMENT_SHADER), p.names ?? [], p.feedback ?? null))?.pop();
    if (made && g.getProgramParameter.call(gl, made, gl.LINK_STATUS)) { p.made = made; return; }
    for (const s of parts) { compile(s); g.attachShader.call(gl, p, s); }
    g.linkProgram.call(gl, p);
  };
  gl.detachShader = (p, s) => { if (!p.made) g.detachShader.call(gl, p, s); };
  gl.deleteProgram = p => { if (p?.made) g.deleteProgram.call(gl, p.made); g.deleteProgram.call(gl, p); };
  for (const n of TAKES_PROGRAM) { const f = g[n]; gl[n] = (p, ...rest) => f.call(gl, p?.made ?? p, ...rest); }
}
