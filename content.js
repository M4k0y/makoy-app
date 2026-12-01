/* Contenido: subtítulos con Whisper local y grabación de voz en off sobre un vídeo */
const dataUrl = p => "/data/" + p.split("/").map(encodeURIComponent).join("/");

MODULES.subs = async el => {
  if (el.dataset.ready) return;
  el.dataset.ready = 1;
  el.innerHTML = `<div class="card">
    <p class="hint" style="margin-top:0">Sube un vídeo o un audio y te devuelvo los subtítulos en .srt (para Premiere: Archivo › Importar, y arrástralo a la secuencia) y el texto completo. Todo se procesa en tu Mac.</p>
    <div class="form">
      <label class="wide">Vídeo o audio<input type="file" id="sbF" accept="video/*,audio/*"></label>
      <label>Estilo<select id="sbS"><option value="frases">Frases (YouTube, vídeos largos)</option><option value="reels">Palabra a palabra (Reels, TikTok)</option></select></label>
      <label>Calidad<select id="sbM"><option value="rapido">Rápida (modelo small, ~500 MB)</option><option value="preciso">Máxima (large-v3-turbo, ~1,6 GB; mejor en el Mac mini)</option></select></label>
      <label class="wide" id="sbBW" hidden style="flex-direction:row;align-items:center;gap:6px;color:var(--ink);font-size:14px"><input type="checkbox" id="sbB"> Además, quemar los subtítulos en el vídeo (MP4 listo para subir)</label>
      <label>Idioma<select id="sbL"><option value="es">Español</option><option value="en">Inglés</option><option value="auto">Detectar</option></select></label>
    </div>
    <div class="actions"><button id="sbGo">Generar subtítulos</button><span class="meta" id="sbMsg"></span></div>
    <p class="hint">La primera vez de cada calidad se descarga el modelo. Un vídeo de 5 minutos tarda alrededor de 1 minuto con la calidad rápida.</p>
  </div><div id="sbRes"></div>`;
  fetch("/api/caps").then(r => r.json()).then(c => { $("#sbBW").hidden = !c.burn; });
  $("#sbGo").onclick = async () => {
    const f = $("#sbF").files[0]; if (!f) return $("#sbMsg").textContent = "Elige un archivo.";
    const fd = new FormData(); fd.append("file", f); fd.append("model", $("#sbM").value); fd.append("style", $("#sbS").value); fd.append("lang", $("#sbL").value); fd.append("burn", $("#sbB").checked);
    $("#sbGo").disabled = true; $("#sbMsg").textContent = "Subiendo…";
    try {
      const r = await fetch("/api/subs", {method: "POST", body: fd}); const j = await r.json();
      if (!r.ok) throw new Error(j.detail || "Error");
      const t0 = Date.now();
      const done = await waitJob(j.id, s => $("#sbMsg").textContent = `${s.message || ""} (${Math.round((Date.now() - t0) / 1000)} s)`);
      const res = done.result;
      $("#sbMsg").textContent = `Listo: ${res.cues} subtítulos${res.lang ? ` · idioma ${res.lang}` : ""}.`;
      $("#sbRes").innerHTML = `<div class="card fade" style="margin-top:12px">
        <div class="actions" style="margin-top:0"><a href="${dataUrl(res.srt)}" download><button>Descargar .srt</button></a>
        <a href="${dataUrl(res.txt)}" download><button class="ghost">Texto completo (.txt)</button></a>
        <button class="ghost" id="sbReveal">Mostrar en Finder</button></div>
        ${res.video ? `<video src="${dataUrl(res.video)}" controls playsinline style="width:100%;max-height:520px;border-radius:12px;background:#000;margin-top:12px"></video>
        <div class="actions"><a href="${dataUrl(res.video)}" download><button>Descargar vídeo subtitulado</button></a></div>` : ""}
        <pre style="white-space:pre-wrap;font:12.5px/1.5 ui-monospace,monospace;background:var(--soft);padding:12px;border-radius:12px;max-height:340px;overflow:auto">${esc(res.preview)}</pre></div>`;
      $("#sbReveal").onclick = () => fetch("/api/reveal-data/" + res.srt.split("/").map(encodeURIComponent).join("/"), {method: "POST"});
    } catch (e) { $("#sbMsg").textContent = e.message; }
    $("#sbGo").disabled = false;
  };
};

MODULES.voz = async el => {
  if (el.dataset.ready) return;
  el.dataset.ready = 1;
  el.innerHTML = `<div class="card">
    <p class="hint" style="margin-top:0">Abre tu vídeo, dale a grabar y habla mientras se reproduce. Después te limpio la voz (paso alto, menos ruido, compresión y −16 LUFS) y bajo el audio original cuando hablas.</p>
    <div class="form"><label class="wide">Vídeo<input type="file" id="vzF" accept="video/*"></label></div>
    <video id="vzV" playsinline controls style="width:100%;max-height:480px;border-radius:12px;background:#000;margin-top:12px" hidden></video>
    <div class="actions" style="align-items:center">
      <button id="vzRec" disabled>● Grabar</button><button class="ghost" id="vzPrev" disabled>Escuchar con la voz</button>
      <label class="meta" style="display:flex;gap:6px;align-items:center">Bajar el audio original al hablar <input type="range" id="vzDuck" min="0" max="1" step="0.05" value="0.6"></label>
      <button id="vzExp" disabled>Exportar vídeo</button><span class="meta" id="vzMsg"></span>
    </div>
    <p class="hint">Usa auriculares para que el micro no recoja el sonido del vídeo. El navegador te pedirá permiso para el micrófono.</p>
  </div><div id="vzRes"></div>`;
  let file = null, voice = null, offset = 0, rec = null, voiceUrl = null;
  const v = $("#vzV");
  $("#vzF").onchange = e => {
    file = e.target.files[0]; if (!file) return;
    v.src = URL.createObjectURL(file); v.hidden = false; $("#vzRec").disabled = false; voice = null;
    $("#vzPrev").disabled = $("#vzExp").disabled = true; $("#vzMsg").textContent = "";
  };
  $("#vzRec").onclick = async () => {
    if (rec) { rec.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}});
      const chunks = [];
      rec = new MediaRecorder(stream);
      rec.ondataavailable = e => chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop()); v.pause();
        voice = new Blob(chunks, {type: rec.mimeType}); voiceUrl && URL.revokeObjectURL(voiceUrl); voiceUrl = URL.createObjectURL(voice);
        rec = null; $("#vzRec").textContent = "● Volver a grabar"; $("#vzPrev").disabled = $("#vzExp").disabled = false;
        $("#vzMsg").textContent = `Voz grabada desde ${fmtT(offset)}.`;
      };
      offset = v.currentTime >= v.duration - 0.5 ? 0 : v.currentTime; v.currentTime = offset;
      rec.start(); await v.play();
      $("#vzRec").textContent = "■ Parar"; $("#vzMsg").textContent = "Grabando…";
      v.onended = () => rec && rec.stop();
    } catch (e) { $("#vzMsg").textContent = "No hay acceso al micrófono: " + e.message; }
  };
  $("#vzPrev").onclick = () => {
    const a = new Audio(voiceUrl); v.currentTime = offset; v.volume = 1 - +$("#vzDuck").value * 0.7;
    v.play(); a.play(); v.onpause = () => a.pause();
  };
  $("#vzExp").onclick = async () => {
    const fd = new FormData(); fd.append("video", file); fd.append("voice", voice, "voz.webm"); fd.append("offset", offset); fd.append("duck", $("#vzDuck").value);
    $("#vzExp").disabled = true; $("#vzMsg").textContent = "Procesando…";
    try {
      const r = await fetch("/api/voiceover", {method: "POST", body: fd}); const d = await r.json();
      if (!r.ok) throw new Error(d.detail || "Error");
      $("#vzMsg").textContent = "Listo.";
      $("#vzRes").innerHTML = `<div class="card fade" style="margin-top:12px"><video src="${dataUrl(d.video)}" controls playsinline style="width:100%;max-height:480px;border-radius:12px;background:#000"></video>
        <div class="actions"><a href="${dataUrl(d.video)}" download><button>Descargar vídeo</button></a><a href="${dataUrl(d.voice)}" download><button class="ghost">Solo la voz (WAV)</button></a></div>
        <p class="hint">La voz suelta te sirve para montarla en Premiere si quieres retocar el ritmo.</p></div>`;
    } catch (e) { $("#vzMsg").textContent = e.message; }
    $("#vzExp").disabled = false;
  };
};
