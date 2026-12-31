// ================= VIBEOS ENGINE (INDEXEDDB + WEB AUDIO) =================
const MOODS = {
    chill:      { label: '🌊 CHILL',      icon: '🌊', title: 'Chill Playlist' },
    sad:        { label: '🌧️ SAD',        icon: '🌧️', title: 'Sad Playlist' },
    energetic:  { label: '⚡ ENERGETIC',  icon: '⚡', title: 'Energetic Playlist' },
    focus:      { label: '🎯 FOCUS',      icon: '🎯', title: 'Focus Playlist' },
    romantic:   { label: '💖 ROMANTIC',   icon: '💖', title: 'Romantic Playlist' },
    devotional: { label: '🕉️ DEVOTIONAL', icon: '🕉️', title: 'Devotional Playlist' }
};

let db = null;
let currentMood = 'chill';
let allTracks = [];
let moodTracks = [];
let currentTrackId = null;
let currentObjectUrl = null;
let isShuffle = false;
let isRepeat = false;
let isBassBoost = false;
let isLofi = false;

const audio = document.getElementById('audioEngine');
const seekBar = document.getElementById('seekBar');
const canvas = document.getElementById('visualizerCanvas');
const ctx = canvas.getContext('2d');

// Web Audio API Nodes
let audioCtx = null;
let analyser = null;
let bassFilter = null;
let dataArray = null;

function initAudioFX() {
    if (audioCtx) {
        if (audioCtx.state === 'suspended') audioCtx.resume();
        return;
    }
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const source = audioCtx.createMediaElementSource(audio);
    bassFilter = audioCtx.createBiquadFilter();
    bassFilter.type = 'lowshelf';
    bassFilter.frequency.value = 180;
    bassFilter.gain.value = isBassBoost ? 9 : 0;

    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 64;
    dataArray = new Uint8Array(analyser.frequencyBinCount);

    source.connect(bassFilter);
    bassFilter.connect(analyser);
    analyser.connect(audioCtx.destination);
    drawVisualizer();
}

function drawVisualizer() {
    requestAnimationFrame(drawVisualizer);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const bars = 28;
    const barW = (canvas.width / bars) - 3;
    const accent = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#38bdf8';

    if (analyser && !audio.paused) {
        analyser.getByteFrequencyData(dataArray);
    }

    for (let i = 0; i < bars; i++) {
        const val = (analyser && !audio.paused) ? dataArray[i] : 14;
        const h = Math.max(5, (val / 255) * canvas.height);
        const x = i * (barW + 3);
        const y = canvas.height - h;

        ctx.fillStyle = accent;
        ctx.shadowColor = accent;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, h, 4);
        ctx.fill();
    }
}

// ================= INDEXEDDB OFFLINE STORAGE =================
function openDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open('VibeOS_MusicDB', 1);
        req.onupgradeneeded = (e) => {
            const database = e.target.result;
            if (!database.objectStoreNames.contains('tracks')) {
                database.createObjectStore('tracks', { keyPath: 'id', autoIncrement: true });
            }
        };
        req.onsuccess = (e) => { db = e.target.result; resolve(db); };
        req.onerror = (e) => reject(e);
    });
}

function loadAllTracks() {
    return new Promise((resolve) => {
        const tx = db.transaction('tracks', 'readonly');
        const req = tx.objectStore('tracks').getAll();
        req.onsuccess = () => {
            allTracks = req.result || [];
            refreshMoodTracks();
            resolve();
        };
    });
}

function saveTrackToDB(file, mood) {
    return new Promise((resolve) => {
        const cleanName = file.name.replace(/\.[^/.]+$/, '');
        const tx = db.transaction('tracks', 'readwrite');
        tx.objectStore('tracks').add({
            name: cleanName,
            mood: mood,
            blob: file,
            addedAt: Date.now()
        });
        tx.oncomplete = () => resolve();
    });
}

function deleteTrack(id, e) {
    e.stopPropagation();
    const tx = db.transaction('tracks', 'readwrite');
    tx.objectStore('tracks').delete(id);
    tx.oncomplete = () => {
        if (currentTrackId === id) {
            audio.pause();
            currentTrackId = null;
            document.getElementById('nowTitle').innerText = 'No Track Selected';
            document.getElementById('playPauseBtn').innerText = '▶';
            document.getElementById('discWrap').classList.remove('playing');
        }
        loadAllTracks();
    };
}

// ================= MOOD & TABS =================
function setMood(mood, btn) {
    currentMood = mood;
    document.body.setAttribute('data-mood', mood);
    document.querySelectorAll('.mood-chip').forEach(c => c.classList.remove('active'));
    if (btn) btn.classList.add('active');

    const info = MOODS[mood];
    document.getElementById('activeMoodBadge').innerText = info.label;
    document.getElementById('discIcon').innerText = info.icon;
    document.getElementById('playlistHeading').innerText = `${info.icon} ${info.title}`;
    document.getElementById('uploadMood').value = mood;

    refreshMoodTracks();
}

function switchTab(name) {
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(`tab-${name}`).classList.add('active');
    document.getElementById(`nav-${name}`).classList.add('active');
}

function refreshMoodTracks() {
    moodTracks = allTracks.filter(t => t.mood === currentMood);
    document.getElementById('trackCountBadge').innerText = `${moodTracks.length} Tracks`;
    renderTrackList();
}

function renderTrackList() {
    const wrap = document.getElementById('trackList');
    const q = (document.getElementById('trackSearch').value || '').toLowerCase();
    const list = moodTracks.filter(t => t.name.toLowerCase().includes(q));

    if (list.length === 0) {
        wrap.innerHTML = `<p class="sub-txt" style="text-align:center;margin-top:12px;">No songs in this mood yet. Go to <b>Studio</b> tab to add MP3s!</p>`;
        return;
    }

    wrap.innerHTML = list.map(t => `
        <div class="track-item ${t.id === currentTrackId ? 'playing' : ''}" onclick="playTrackById(${t.id})">
            <div class="track-left">
                <span>${t.id === currentTrackId ? '🔊' : '🎵'}</span>
                <span class="track-name">${t.name}</span>
            </div>
            <button class="del-btn" onclick="deleteTrack(${t.id}, event)">✖</button>
        </div>
    `).join('');
}

// ================= PLAYBACK & AUTO-PLAY NEXT =================
function playTrackById(id) {
    const track = allTracks.find(t => t.id === id);
    if (!track) return;

    initAudioFX();
    if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = URL.createObjectURL(track.blob);
    currentTrackId = track.id;

    audio.src = currentObjectUrl;
    audio.playbackRate = isLofi ? 0.85 : 1.0;
    audio.play();

    document.getElementById('nowTitle').innerText = track.name;
    document.getElementById('nowSub').innerText = `${MOODS[track.mood].label} • Offline Audio`;
    document.getElementById('playPauseBtn').innerText = '⏸';
    document.getElementById('discWrap').classList.add('playing');
    renderTrackList();
}

function togglePlay() {
    if (!currentTrackId) {
        if (moodTracks.length > 0) {
            playTrackById(moodTracks[0].id);
        } else {
            alert('Please add MP3 songs in the Studio tab first!');
            switchTab('studio');
        }
        return;
    }
    initAudioFX();
    if (audio.paused) {
        audio.play();
        document.getElementById('playPauseBtn').innerText = '⏸';
        document.getElementById('discWrap').classList.add('playing');
    } else {
        audio.pause();
        document.getElementById('playPauseBtn').innerText = '▶';
        document.getElementById('discWrap').classList.remove('playing');
    }
}

function nextTrack() {
    if (moodTracks.length === 0) return;
    if (isShuffle && moodTracks.length > 1) {
        const rand = moodTracks[Math.floor(Math.random() * moodTracks.length)];
        playTrackById(rand.id);
        return;
    }
    const idx = moodTracks.findIndex(t => t.id === currentTrackId);
    const nextIdx = (idx + 1) % moodTracks.length;
    playTrackById(moodTracks[nextIdx].id);
}

function prevTrack() {
    if (moodTracks.length === 0) return;
    const idx = moodTracks.findIndex(t => t.id === currentTrackId);
    const prevIdx = (idx - 1 + moodTracks.length) % moodTracks.length;
    playTrackById(moodTracks[prevIdx].id);
}

// Auto-Play Next Song When Current Song Ends
audio.addEventListener('ended', () => {
    if (isRepeat) {
        audio.currentTime = 0;
        audio.play();
    } else {
        nextTrack();
    }
});

// Seekbar & Time
function fmtTime(s) {
    if (isNaN(s)) return '0:00';
    const m = Math.floor(s / 60);
    const sec = String(Math.floor(s % 60)).padStart(2, '0');
    return `${m}:${sec}`;
}

audio.addEventListener('timeupdate', () => {
    if (!audio.duration) return;
    seekBar.value = (audio.currentTime / audio.duration) * 100;
    document.getElementById('currTime').innerText = fmtTime(audio.currentTime);
    document.getElementById('durTime').innerText = fmtTime(audio.duration);
});

seekBar.addEventListener('input', () => {
    if (audio.duration) {
        audio.currentTime = (seekBar.value / 100) * audio.duration;
    }
});

// FX & Modes
function toggleShuffle() {
    isShuffle = !isShuffle;
    document.getElementById('shuffleBtn').classList.toggle('active', isShuffle);
}

function toggleRepeat() {
    isRepeat = !isRepeat;
    document.getElementById('repeatBtn').classList.toggle('active', isRepeat);
}

function toggleBass() {
    isBassBoost = !isBassBoost;
    const btn = document.getElementById('bassBtn');
    btn.classList.toggle('active', isBassBoost);
    btn.innerText = `🔊 Bass Boost: ${isBassBoost ? 'ON' : 'OFF'}`;
    if (bassFilter) bassFilter.gain.value = isBassBoost ? 9 : 0;
}

function toggleLofi() {
    isLofi = !isLofi;
    const btn = document.getElementById('lofiBtn');
    btn.classList.toggle('active', isLofi);
    btn.innerText = `🌙 Lo-Fi (0.85x): ${isLofi ? 'ON' : 'OFF'}`;
    audio.playbackRate = isLofi ? 0.85 : 1.0;
}

// ================= UPLOAD MP3 HANDLER =================
document.getElementById('mp3FileInput').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const targetMood = document.getElementById('uploadMood').value;
    for (const file of files) {
        await saveTrackToDB(file, targetMood);
    }

    e.target.value = '';
    await loadAllTracks();
    const st = document.getElementById('uploadStatus');
    st.innerText = `✅ ${files.length} track(s) added to ${MOODS[targetMood].label}!`;
    st.style.display = 'block';
});

// ================= SLEEP TIMER =================
let sleepTimerId = null;
function setSleepTimer(mins, btn) {
    document.querySelectorAll('.sleep-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    if (sleepTimerId) clearTimeout(sleepTimerId);

    const status = document.getElementById('sleepStatus');
    if (mins === 0) {
        status.innerText = 'OFF';
        return;
    }

    status.innerText = `${mins}m Active`;
    sleepTimerId = setTimeout(() => {
        audio.pause();
        document.getElementById('playPauseBtn').innerText = '▶';
        document.getElementById('discWrap').classList.remove('playing');
        status.innerText = 'Finished';
    }, mins * 60000);
}

// INIT
openDB().then(loadAllTracks);

// ================= CIRCULAR BASS WAVE + EQ + UP NEXT =================
const ringCanvas = document.getElementById('ringCanvas');
const ringCtx = ringCanvas ? ringCanvas.getContext('2d') : null;
let trebleFilter = null;

// Circular NCS-Style Bass Wave Loop
// ================= SMOOTH LIQUID WAVE AROUND DISC =================
let wavePhase = 0;

function drawCircularWave() {
    requestAnimationFrame(drawCircularWave);
    if (!ringCtx) return;

    const w = ringCanvas.width;
    const h = ringCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const baseR = 92;

    ringCtx.clearRect(0, 0, w, h);
    const accent = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#38bdf8';
    const isPlaying = analyser && !audio.paused && dataArray;

    let bassSum = 0;
    if (isPlaying) {
        for (let i = 0; i < 6; i++) bassSum += dataArray[i];
    }
    const bassAvg = isPlaying ? bassSum / 6 : 0;
    wavePhase += isPlaying ? 0.045 : 0.015;

    // ২ স্তরের মসৃণ নিয়ন ঢেউ (Outer Soft Glow + Inner Sharp Wave)
    const layers = [
        { offset: 4, amp: 14, alpha: 0.35, width: 5, speed: 1 },
        { offset: 0, amp: 10, alpha: 0.95, width: 2.8, speed: -1.3 }
    ];

    layers.forEach(layer => {
        const points = 72;
        const pts = [];

        for (let i = 0; i < points; i++) {
            const angle = (i / points) * Math.PI * 2;
            const freqVal = isPlaying ? dataArray[i % dataArray.length] / 255 : 0.08;
            const ripple = Math.sin(angle * 6 + wavePhase * layer.speed) * (isPlaying ? 4 + freqVal * layer.amp : 2.5);
            const r = baseR + layer.offset + ripple + (bassAvg / 255) * 6;
            pts.push({
                x: cx + Math.cos(angle) * r,
                y: cy + Math.sin(angle) * r
            });
        }

        ringCtx.save();
        ringCtx.globalAlpha = layer.alpha;
        ringCtx.strokeStyle = accent;
        ringCtx.lineWidth = layer.width;
        ringCtx.shadowColor = accent;
        ringCtx.shadowBlur = 16;
        ringCtx.beginPath();

        for (let i = 0; i < points; i++) {
            const curr = pts[i];
            const next = pts[(i + 1) % points];
            const midX = (curr.x + next.x) / 2;
            const midY = (curr.y + next.y) / 2;
            if (i === 0) ringCtx.moveTo(midX, midY);
            else ringCtx.quadraticCurveTo(curr.x, curr.y, midX, midY);
        }
        ringCtx.closePath();
        ringCtx.stroke();
        ringCtx.restore();
    });

    // বিটের সাথে ডিস্কের হালকা পাম্প
    const core = document.getElementById('discCore');
    if (core) {
        const scale = isPlaying ? 1 + (bassAvg / 255) * 0.07 : 1;
        core.style.transform = `scale(${scale.toFixed(3)})`;
    }
}
drawCircularWave();

// ================= SMART AUTO-SWITCH ON MOOD CHANGE =================
const _origSetMoodAuto = setMood;
setMood = function(mood, btn) {
    const wasPlaying = !audio.paused && currentTrackId !== null;
    _origSetMoodAuto(mood, btn);
    if (wasPlaying && moodTracks.length > 0) {
        playTrackById(moodTracks[0].id);
    }
};

// Sound Profile / EQ Presets
function setEqPreset(mode, btn) {
    document.querySelectorAll('.eq-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    document.getElementById('eqBadge').innerText = mode.toUpperCase();

    if (!bassFilter) return;
    if (mode === 'normal') {
        bassFilter.gain.value = isBassBoost ? 9 : 0;
    } else if (mode === 'club') {
        bassFilter.gain.value = 12;
    } else if (mode === 'vocal') {
        bassFilter.gain.value = -3;
    } else if (mode === 'crystal') {
        bassFilter.gain.value = 4;
    }
}

// Up Next Queue Renderer
function renderUpNext() {
    const wrap = document.getElementById('upNextList');
    if (!wrap) return;

    if (moodTracks.length <= 1) {
        wrap.innerHTML = `<p class="sub-txt" style="text-align:center;margin:4px 0;">Add more songs to this mood to see Up Next queue.</p>`;
        return;
    }

    const currIdx = moodTracks.findIndex(t => t.id === currentTrackId);
    const upcoming = [];
    for (let i = 1; i <= Math.min(3, moodTracks.length - 1); i++) {
        upcoming.push(moodTracks[(currIdx + i) % moodTracks.length]);
    }

    wrap.innerHTML = upcoming.map((t, idx) => `
        <div class="upnext-item" onclick="playTrackById(${t.id})">
            <span class="upnext-name">${idx + 1}. ${t.name}</span>
            <span class="upnext-tag">PLAY ▶</span>
        </div>
    `).join('');
}

const _origRefreshMood = refreshMoodTracks;
refreshMoodTracks = function() {
    _origRefreshMood();
    renderUpNext();
};

const _origPlayTrack = playTrackById;
playTrackById = function(id) {
    _origPlayTrack(id);
    renderUpNext();
};

// ================= SVG PLAY/PAUSE, VOLUME, MOOD COUNTS & LOCK-SCREEN =================
const PLAY_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
const PAUSE_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';

function syncPlayIcon() {
    const btn = document.getElementById('playPauseBtn');
    if (btn) btn.innerHTML = audio.paused ? PLAY_SVG : PAUSE_SVG;
}

audio.addEventListener('play', syncPlayIcon);
audio.addEventListener('pause', syncPlayIcon);

// Update Track Counts on Every Mood Chip
function updateMoodCounts() {
    Object.keys(MOODS).forEach(m => {
        const el = document.getElementById(`cnt-${m}`);
        if (el) el.innerText = allTracks.filter(t => t.mood === m).length;
    });
}

const _origRefreshCounts = refreshMoodTracks;
refreshMoodTracks = function() {
    _origRefreshCounts();
    updateMoodCounts();
};

// Volume Control
const volBar = document.getElementById('volBar');
const volPct = document.getElementById('volPct');
if (volBar) {
    volBar.addEventListener('input', () => {
        audio.volume = volBar.value / 100;
        if (volPct) volPct.innerText = `${volBar.value}%`;
    });
}

// Keep FX Labels Clean (No ON/OFF clutter)
toggleBass = function() {
    isBassBoost = !isBassBoost;
    const btn = document.getElementById('bassBtn');
    btn.classList.toggle('active', isBassBoost);
    if (bassFilter) bassFilter.gain.value = isBassBoost ? 9 : 0;
};

toggleLofi = function() {
    isLofi = !isLofi;
    const btn = document.getElementById('lofiBtn');
    btn.classList.toggle('active', isLofi);
    audio.playbackRate = isLofi ? 0.85 : 1.0;
};

// Lock-Screen & Notification Bar Controls (Media Session API)
const _origPlayMedia = playTrackById;
playTrackById = function(id) {
    _origPlayMedia(id);
    syncPlayIcon();
    const track = allTracks.find(t => t.id === id);
    if (track && 'mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
            title: track.name,
            artist: MOODS[track.mood].label,
            album: 'VibeOS Offline'
        });
        navigator.mediaSession.setActionHandler('play', () => togglePlay());
        navigator.mediaSession.setActionHandler('pause', () => togglePlay());
        navigator.mediaSession.setActionHandler('previoustrack', () => prevTrack());
        navigator.mediaSession.setActionHandler('nexttrack', () => nextTrack());
    }
};

// Sync initial counts & icon
syncPlayIcon();
updateMoodCounts();

// ================= FAST FIX: COUNT + REAL VOLUME + STRONG BASS =================
let masterGain = null;

// 1. Web Audio GainNode যুক্ত করা যাতে ভলিউম ও বেস ১০০% কাজ করে
const _origInitFX = initAudioFX;
initAudioFX = function() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const source = audioCtx.createMediaElementSource(audio);

        bassFilter = audioCtx.createBiquadFilter();
        bassFilter.type = 'lowshelf';
        bassFilter.frequency.value = 120;
        bassFilter.gain.value = isBassBoost ? 14 : 0;

        masterGain = audioCtx.createGain();
        const v = document.getElementById('volBar');
        masterGain.gain.value = v ? (v.value / 100) : 1;

        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        dataArray = new Uint8Array(analyser.frequencyBinCount);

        source.connect(bassFilter);
        bassFilter.connect(masterGain);
        masterGain.connect(analyser);
        analyser.connect(audioCtx.destination);
        drawVisualizer();
    } else if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
};

// 2. রিয়েল-টাইম ভলিউম কন্ট্রোল (GainNode + Audio Element দুটোই)
const _vBar = document.getElementById('volBar');
const _vPct = document.getElementById('volPct');
if (_vBar) {
    _vBar.oninput = () => {
        const val = _vBar.value / 100;
        audio.volume = val;
        if (masterGain && audioCtx) {
            masterGain.gain.setTargetAtTime(val, audioCtx.currentTime, 0.02);
        }
        if (_vPct) _vPct.innerText = `${_vBar.value}%`;
    };
}

// 3. পাওয়ারফুল বেস বুস্ট (14dB)
toggleBass = function() {
    isBassBoost = !isBassBoost;
    const btn = document.getElementById('bassBtn');
    if (btn) btn.classList.toggle('active', isBassBoost);
    if (bassFilter && audioCtx) {
        bassFilter.gain.setTargetAtTime(isBassBoost ? 14 : 0, audioCtx.currentTime, 0.05);
    }
};

// 4. মুড কাউন্ট (Chill 1, Sad 0...) অটো-আপডেট ফিক্স
function forceUpdateCounts() {
    Object.keys(MOODS).forEach(m => {
        const el = document.getElementById(`cnt-${m}`);
        if (el) el.innerText = allTracks.filter(t => t.mood === m).length;
    });
}

const _origLoadAll = loadAllTracks;
loadAllTracks = async function() {
    await _origLoadAll();
    forceUpdateCounts();
};

// পেজ লোড হওয়ার ১ সেকেন্ড পর নিশ্চিতভাবে কাউন্ট আপডেট করবে
setTimeout(forceUpdateCounts, 800);

// ================= 200% VOLUME BOOST + PARTICLES + RIPPLE =================

// 1. Real 200% Volume Booster (GainNode = 0.0 to 2.0)
const vSlider = document.getElementById('volBar');
const vText = document.getElementById('volPct');
const vWrap = document.querySelector('.volume-wrap');

if (vSlider) {
    vSlider.oninput = () => {
        const pct = parseInt(vSlider.value, 10);
        const gainVal = pct / 100; // 200% = 2.0x Gain

        // audio.volume max 1.0, বাকি 200% বুস্ট করবে masterGain
        audio.volume = Math.min(1, gainVal);
        if (masterGain && audioCtx) {
            masterGain.gain.setTargetAtTime(gainVal, audioCtx.currentTime, 0.02);
        }

        if (vText) vText.innerText = `${pct}%`;
        if (vWrap) vWrap.classList.toggle('overdrive', pct > 100);
    };
}

// 2. Floating Neon Particles Generator
(function spawnParticles() {
    for (let i = 0; i < 16; i++) {
        const p = document.createElement('div');
        p.className = 'vibe-particle';
        const size = 3 + Math.random() * 4;
        p.style.width = p.style.height = `${size}px`;
        p.style.left = `${Math.random() * 100}vw`;
        p.style.setProperty('--dur', `${6 + Math.random() * 7}s`);
        p.style.setProperty('--drift', `${(Math.random() - 0.5) * 60}px`);
        p.style.animationDelay = `${Math.random() * 6}s`;
        document.body.appendChild(p);
    }
})();

// 3. Beat Edge Glow Sync
const appShellEl = document.querySelector('.app-shell');
audio.addEventListener('play', () => appShellEl && appShellEl.classList.add('beating'));
audio.addEventListener('pause', () => appShellEl && appShellEl.classList.remove('beating'));

// 4. Touch Ripple on Every Button
document.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const wave = document.createElement('span');
    wave.className = 'v-ripple';
    wave.style.width = wave.style.height = `${size}px`;
    wave.style.left = `${e.clientX - rect.left - size / 2}px`;
    wave.style.top = `${e.clientY - rect.top - size / 2}px`;
    btn.appendChild(wave);
    setTimeout(() => wave.remove(), 550);
});

// ================= 8D AUDIO, 3-MODE VISUALIZER, SHOCKWAVES, VIBE MODE & FAVS =================
let pannerNode = null;
let is8DAudio = false;
let panAngle = 0;
let vizMode = 0; // 0: Neon Bars, 1: Electric Wave, 2: Mirror Pulse
let timeData = null;
let lastShockTime = 0;
let favIds = JSON.parse(localStorage.getItem('vibeos_favs_v1') || '[]');

// 1. Upgrade Audio Chain with 8D StereoPannerNode
initAudioFX = function() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const source = audioCtx.createMediaElementSource(audio);

        bassFilter = audioCtx.createBiquadFilter();
        bassFilter.type = 'lowshelf';
        bassFilter.frequency.value = 120;
        bassFilter.gain.value = isBassBoost ? 14 : 0;

        pannerNode = audioCtx.createStereoPanner ? audioCtx.createStereoPanner() : null;

        masterGain = audioCtx.createGain();
        const v = document.getElementById('volBar');
        masterGain.gain.value = v ? (v.value / 100) : 1;

        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 128;
        dataArray = new Uint8Array(analyser.frequencyBinCount);
        timeData = new Uint8Array(analyser.fftSize);

        source.connect(bassFilter);
        if (pannerNode) {
            bassFilter.connect(pannerNode);
            pannerNode.connect(masterGain);
        } else {
            bassFilter.connect(masterGain);
        }
        masterGain.connect(analyser);
        analyser.connect(audioCtx.destination);
        drawProVisualizer();
    } else if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
};

// 2. 8D Audio 360-Degree Rotation Loop
function toggle8DAudio() {
    is8DAudio = !is8DAudio;
    const btn = document.getElementById('audio8dBtn');
    if (btn) btn.classList.toggle('active', is8DAudio);
    if (!is8DAudio && pannerNode && audioCtx) {
        pannerNode.pan.setTargetAtTime(0, audioCtx.currentTime, 0.08);
    }
}

setInterval(() => {
    if (is8DAudio && pannerNode && audioCtx && !audio.paused) {
        panAngle += 0.05;
        pannerNode.pan.setTargetAtTime(Math.sin(panAngle), audioCtx.currentTime, 0.04);
    }
}, 50);

// 3. Tap-to-Change 3-Mode Visualizer + Bass Shockwave Trigger
canvas.addEventListener('click', () => {
    vizMode = (vizMode + 1) % 3;
});

function spawnShockwave() {
    const wrap = document.getElementById('discWrap');
    if (!wrap) return;
    const ring = document.createElement('div');
    ring.className = 'shockwave-ring';
    wrap.appendChild(ring);
    setTimeout(() => ring.remove(), 880);
}

function drawProVisualizer() {
    requestAnimationFrame(drawProVisualizer);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const accent = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#38bdf8';
    const isPlaying = analyser && !audio.paused;

    if (isPlaying) {
        analyser.getByteFrequencyData(dataArray);
        analyser.getByteTimeDomainData(timeData);

        // Heavy Bass Hit => Shockwave Ring Burst!
        const bassHit = (dataArray[0] + dataArray[1] + dataArray[2]) / 3;
        const now = performance.now();
        if (bassHit > 215 && now - lastShockTime > 420) {
            lastShockTime = now;
            spawnShockwave();
        }
    }

    ctx.fillStyle = accent;
    ctx.strokeStyle = accent;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 12;

    if (vizMode === 0) {
        // MODE 1: NEON BARS
        const bars = 30;
        const barW = (canvas.width / bars) - 3;
        for (let i = 0; i < bars; i++) {
            const val = isPlaying ? dataArray[i] : 14;
            const h = Math.max(4, (val / 255) * canvas.height);
            ctx.beginPath();
            ctx.roundRect(i * (barW + 3), canvas.height - h, barW, h, 4);
            ctx.fill();
        }
    } else if (vizMode === 1) {
        // MODE 2: ELECTRIC OSCILLOSCOPE WAVE
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        const len = timeData ? timeData.length : 64;
        const slice = canvas.width / len;
        for (let i = 0; i < len; i++) {
            const v = isPlaying ? timeData[i] / 128.0 : 1.0;
            const y = (v * canvas.height) / 2;
            if (i === 0) ctx.moveTo(0, y);
            else ctx.lineTo(i * slice, y);
        }
        ctx.stroke();
    } else {
        // MODE 3: MIRROR PULSE
        const bars = 26;
        const barW = (canvas.width / bars) - 3;
        const midY = canvas.height / 2;
        for (let i = 0; i < bars; i++) {
            const val = isPlaying ? dataArray[i] : 14;
            const h = Math.max(4, (val / 255) * (canvas.height * 0.9));
            ctx.beginPath();
            ctx.roundRect(i * (barW + 3), midY - h / 2, barW, h, 4);
            ctx.fill();
        }
    }
}

// 4. Fullscreen Vibe Mode
function toggleVibeMode() {
    document.body.classList.toggle('vibe-mode');
}

// 5. Auto-Scrolling Title & Favorite Heart
function updateFavUI() {
    const btn = document.getElementById('favBtn');
    if (!btn) return;
    const isFav = currentTrackId && favIds.includes(currentTrackId);
    btn.innerText = isFav ? '❤️' : '🤍';
    btn.classList.toggle('loved', Boolean(isFav));
}

function toggleFavorite() {
    if (!currentTrackId) return;
    if (favIds.includes(currentTrackId)) {
        favIds = favIds.filter(id => id !== currentTrackId);
    } else {
        favIds.push(currentTrackId);
    }
    localStorage.setItem('vibeos_favs_v1', JSON.stringify(favIds));
    updateFavUI();
}

const _origPlayVibePro = playTrackById;
playTrackById = function(id) {
    _origPlayVibePro(id);
    updateFavUI();
    const titleEl = document.getElementById('nowTitle');
    if (titleEl) {
        const raw = titleEl.innerText;
        titleEl.classList.remove('scrolling');
        if (raw.length > 24) {
            titleEl.innerText = `${raw}   ✦   ${raw}`;
            titleEl.classList.add('scrolling');
        }
    }
};

// ================= STRONGER AUDIBLE BASS BOOST (150Hz PUNCH) =================
toggleBass = function() {
    isBassBoost = !isBassBoost;
    const btn = document.getElementById('bassBtn');
    if (btn) btn.classList.toggle('active', isBassBoost);
    if (bassFilter && audioCtx) {
        bassFilter.frequency.value = 150;
        bassFilter.gain.setTargetAtTime(isBassBoost ? 16 : 0, audioCtx.currentTime, 0.04);
    }
};

// ================= ALL TAB + SNAPTUBE AUTO-SCAN + SHIFT MOOD =================
MOODS.all = { label: '🎵 ALL SONGS', icon: '🎵', title: 'All Songs' };
currentMood = 'all';
document.body.setAttribute('data-mood', 'all');

let deviceTracks = [];
let deviceMoodMap = JSON.parse(localStorage.getItem('vibeos_dev_moods_v1') || '{}');

function getCombinedTracks() {
    return [...allTracks, ...deviceTracks];
}

// 1. All Tab + Filtered Mood Tracks
refreshMoodTracks = function() {
    const combined = getCombinedTracks();
    moodTracks = (currentMood === 'all')
        ? combined
        : combined.filter(t => t.mood === currentMood);

    const badge = document.getElementById('trackCountBadge');
    if (badge) badge.innerText = `${moodTracks.length} Tracks`;

    // Update every mood chip count
    const allEl = document.getElementById('cnt-all');
    if (allEl) allEl.innerText = combined.length;
    ['chill', 'sad', 'energetic', 'focus', 'romantic', 'devotional'].forEach(m => {
        const el = document.getElementById(`cnt-${m}`);
        if (el) el.innerText = combined.filter(t => t.mood === m).length;
    });

    renderTrackList();
    if (typeof renderUpNext === 'function') renderUpNext();
};

// 2. Track List with Mood Shift Dropdown
renderTrackList = function() {
    const wrap = document.getElementById('trackList');
    if (!wrap) return;
    const q = (document.getElementById('trackSearch')?.value || '').toLowerCase();
    const list = moodTracks.filter(t => t.name.toLowerCase().includes(q));

    if (list.length === 0) {
        wrap.innerHTML = `<p class="sub-txt" style="text-align:center;margin-top:12px;">No songs here yet. Tap <b>🔄 Scan</b> or add from <b>Studio</b>!</p>`;
        return;
    }

    const moodOpts = [
        ['all', 'All'], ['chill', 'Chill'], ['sad', 'Sad'],
        ['energetic', 'Energetic'], ['focus', 'Focus'],
        ['romantic', 'Romantic'], ['devotional', 'Devotional']
    ];

    wrap.innerHTML = list.map(t => {
        const safeId = JSON.stringify(t.id);
        const optionsHtml = moodOpts.map(([val, lbl]) =>
            `<option value="${val}" ${t.mood === val ? 'selected' : ''}>${lbl}</option>`
        ).join('');

        return `
        <div class="track-item ${t.id === currentTrackId ? 'playing' : ''}" onclick='playTrackById(${safeId})'>
            <div class="track-left">
                <span>${t.id === currentTrackId ? '🔊' : (t.isDevice ? '📱' : '🎵')}</span>
                <span class="track-name">${t.name}</span>
            </div>
            <div class="track-actions" onclick="event.stopPropagation()">
                <select class="mood-shift-sel" title="Move to Mood" onchange='shiftTrackMood(${safeId}, this.value)'>
                    ${optionsHtml}
                </select>
                ${t.isDevice ? '' : `<button class="del-btn" onclick="deleteTrack(${t.id}, event)">✖</button>`}
            </div>
        </div>`;
    }).join('');
};

// 3. Shift Any Song to Any Mood (Works for Both Studio & SnapTube Songs)
function shiftTrackMood(id, newMood) {
    if (String(id).startsWith('dev_')) {
        const t = deviceTracks.find(x => x.id === id);
        if (t) {
            t.mood = newMood;
            deviceMoodMap[t.path] = newMood;
            localStorage.setItem('vibeos_dev_moods_v1', JSON.stringify(deviceMoodMap));
            refreshMoodTracks();
        }
    } else {
        const tx = db.transaction('tracks', 'readwrite');
        const store = tx.objectStore('tracks');
        const req = store.get(id);
        req.onsuccess = () => {
            const data = req.result;
            if (data) {
                data.mood = newMood;
                store.put(data);
            }
        };
        tx.oncomplete = () => loadAllTracks();
    }
}

// 4. Support Playing Both IndexedDB Blobs & Scanned Phone Audio Files
const _origPlayAny = playTrackById;
playTrackById = function(id) {
    const track = getCombinedTracks().find(t => t.id === id);
    if (!track) return;

    if (!track.isDevice) {
        _origPlayAny(id);
        return;
    }

    initAudioFX();
    currentTrackId = track.id;
    audio.src = track.srcUrl;
    audio.playbackRate = isLofi ? 0.85 : 1.0;
    audio.play();

    const titleEl = document.getElementById('nowTitle');
    if (titleEl) {
        titleEl.classList.remove('scrolling');
        titleEl.innerText = track.name.length > 24 ? `${track.name}   ✦   ${track.name}` : track.name;
        if (track.name.length > 24) titleEl.classList.add('scrolling');
    }
    const subEl = document.getElementById('nowSub');
    if (subEl) subEl.innerText = `${(MOODS[track.mood] || MOODS.all).label} • Phone Storage`;

    document.getElementById('discWrap')?.classList.add('playing');
    if (typeof syncPlayIcon === 'function') syncPlayIcon();
    if (typeof updateFavUI === 'function') updateFavUI();
    renderTrackList();
    if (typeof renderUpNext === 'function') renderUpNext();

    if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
            title: track.name,
            artist: (MOODS[track.mood] || MOODS.all).label,
            album: 'VibeOS'
        });
    }
};

// 5. Auto-Scan Phone Folders (SnapTube, Download, Music) in Android APK
async function scanDeviceAudio(showAlert = false) {
    const cap = window.Capacitor;
    const FS = cap?.Plugins?.Filesystem;
    if (!FS) {
        if (showAlert) alert('Auto-Scan works inside the Android APK on your phone!');
        return;
    }

    try {
        await FS.requestPermissions();
        const audioExt = /\.(mp3|m4a|aac|wav|ogg|flac|opus)$/i;
        const blockWords = /(record|call|voice|whatsapp|ptt|aud-|ringtone)/i;
        const MIN_SONG_BYTES = 600000; // ১.২ MB-এর কম হলে (রিংটোন/ছোট ক্লিপ) বাদ দেবে
        const targetFolders = [
            'Music',
            'snaptube/download/SnapTube Audio',
            'snaptube/download'
        ];
        const found = [];
        const seenPaths = new Set();

        async function scanDir(dirPath, depth) {
            if (depth > 2) return;
            try {
                const res = await FS.readdir({ path: dirPath, directory: 'EXTERNAL_STORAGE' });
                for (const f of (res.files || [])) {
                    const fName = typeof f === 'string' ? f : f.name;
                    if (!fName || fName.startsWith('.') || blockWords.test(fName)) continue;

                    const fullPath = `${dirPath}/${fName}`;
                    const isDir = (typeof f === 'object' && f.type === 'directory');

                    if (isDir) {
                        await scanDir(fullPath, depth + 1);
                    } else if (audioExt.test(fName) && !seenPaths.has(fullPath)) {
                        // রিংটোন বা ১ মিনিটের কম অডিও (১.২ MB-এর নিচে) স্কিপ করবে
                        const fSize = (typeof f === 'object' && typeof f.size === 'number') ? f.size : 0;
                        if (fSize > 0 && fSize < MIN_SONG_BYTES) continue;

                        seenPaths.add(fullPath);
                        const uriRes = await FS.getUri({ path: fullPath, directory: 'EXTERNAL_STORAGE' });
                        const srcUrl = cap.convertFileSrc(uriRes.uri);

                        found.push({
                            id: 'dev_' + found.length + '_' + fName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12),
                            name: fName.replace(/\.[^/.]+$/, ''),
                            mood: deviceMoodMap[fullPath] || 'all',
                            path: fullPath,
                            srcUrl: srcUrl,
                            isDevice: true
                        });
                    }
                }
            } catch (_) {}
        }

        for (const folder of targetFolders) {
            await scanDir(folder, 0);
        }

        deviceTracks = found;
        refreshMoodTracks();
        if (showAlert) alert(`✅ Found ${found.length} songs!`);
    } catch (err) {
        if (showAlert) alert('Please allow Music/Audio permission for VibeOS in Phone Settings.');
    }
}

// অ্যাপ খুললেই অটোমেটিক স্ক্যান করবে
setTimeout(() => {
    setMood('all', document.querySelector('.mood-chip'));
    scanDeviceAudio(false);
}, 900);

// ================= NATIVE ANDROID NOTIFICATION CONTROLS + ALL COUNT FIX =================
function syncAllMoodCountsFix() {
    const combined = getCombinedTracks();
    const allEl = document.getElementById('cnt-all');
    if (allEl) allEl.innerText = combined.length;
    ['chill', 'sad', 'energetic', 'focus', 'romantic', 'devotional'].forEach(m => {
        const el = document.getElementById(`cnt-${m}`);
        if (el) el.innerText = combined.filter(t => t.mood === m).length;
    });
}

updateMoodCounts = syncAllMoodCountsFix;
forceUpdateCounts = syncAllMoodCountsFix;

function updateNativeNotification(track) {
    const MS = window.Capacitor?.Plugins?.MediaSession;
    if (!MS || !track) return;

    MS.setMetadata({
        title: track.name,
        artist: (MOODS[track.mood] || MOODS.all).label,
        album: 'VibeOS Player'
    }).catch(() => {});

    MS.setPlaybackState({
        playbackState: audio.paused ? 'paused' : 'playing'
    }).catch(() => {});

    MS.setActionHandler({ action: 'play' }, () => togglePlay());
    MS.setActionHandler({ action: 'pause' }, () => togglePlay());
    MS.setActionHandler({ action: 'previoustrack' }, () => prevTrack());
    MS.setActionHandler({ action: 'nexttrack' }, () => nextTrack());
}

const _origPlayNotif = playTrackById;
playTrackById = function(id) {
    _origPlayNotif(id);
    const track = getCombinedTracks().find(t => t.id === id);
    updateNativeNotification(track);
};

audio.addEventListener('play', () => {
    const MS = window.Capacitor?.Plugins?.MediaSession;
    if (MS) MS.setPlaybackState({ playbackState: 'playing' }).catch(() => {});
});

audio.addEventListener('pause', () => {
    const MS = window.Capacitor?.Plugins?.MediaSession;
    if (MS) MS.setPlaybackState({ playbackState: 'paused' }).catch(() => {});
});

setTimeout(syncAllMoodCountsFix, 1200);

// ================= CANVAS LAG FIX (DISABLE HEAVY SHADOWBLUR) =================
if (ringCtx) {
    Object.defineProperty(ringCtx, 'shadowBlur', { set() {}, get() { return 0; } });
}
if (ctx) {
    Object.defineProperty(ctx, 'shadowBlur', { set() {}, get() { return 0; } });
}

// ================= ULTIMATE LAG KILLER (ZERO REFLOW + SMART FPS) =================
let _cachedAccent = '#38bdf8';
function refreshAccentCache() {
    _cachedAccent = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#38bdf8';
}
refreshAccentCache();

const _origSetMoodCache = setMood;
setMood = function(mood, btn) {
    _origSetMoodCache(mood, btn);
    setTimeout(refreshAccentCache, 50);
};

let _lastWaveFrame = 0;
drawCircularWave = function(ts) {
    requestAnimationFrame(drawCircularWave);
    if (!ringCtx) return;

    const isPlaying = analyser && !audio.paused && dataArray;
    if (!isPlaying && ts - _lastWaveFrame < 120) return;
    if (isPlaying && ts - _lastWaveFrame < 32) return;
    _lastWaveFrame = ts;

    const w = ringCanvas.width;
    const h = ringCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const baseR = 92;

    ringCtx.clearRect(0, 0, w, h);
    let bassAvg = 0;
    if (isPlaying) {
        for (let i = 0; i < 6; i++) bassAvg += dataArray[i];
        bassAvg /= 6;
    }
    wavePhase += isPlaying ? 0.08 : 0.03;

    const layers = [
        { offset: 4, amp: 12, alpha: 0.35, width: 4.5, speed: 1 },
        { offset: 0, amp: 9,  alpha: 0.95, width: 2.6, speed: -1.3 }
    ];

    layers.forEach(layer => {
        const points = 64;
        const pts = [];
        for (let i = 0; i < points; i++) {
            const angle = (i / points) * Math.PI * 2;
            const freqVal = isPlaying ? dataArray[i % dataArray.length] / 255 : 0.08;
            const ripple = Math.sin(angle * 6 + wavePhase * layer.speed) * (isPlaying ? 3.5 + freqVal * layer.amp : 2);
            const r = baseR + layer.offset + ripple + (bassAvg / 255) * 5;
            pts.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r });
        }

        ringCtx.save();
        ringCtx.globalAlpha = layer.alpha;
        ringCtx.strokeStyle = _cachedAccent;
        ringCtx.lineWidth = layer.width;
        ringCtx.beginPath();
        for (let i = 0; i < points; i++) {
            const curr = pts[i];
            const next = pts[(i + 1) % points];
            const midX = (curr.x + next.x) / 2;
            const midY = (curr.y + next.y) / 2;
            if (i === 0) ringCtx.moveTo(midX, midY);
            else ringCtx.quadraticCurveTo(curr.x, curr.y, midX, midY);
        }
        ringCtx.closePath();
        ringCtx.stroke();
        ringCtx.restore();
    });
};

let _lastVizFrame = 0;
drawProVisualizer = function(ts) {
    requestAnimationFrame(drawProVisualizer);
    const isPlaying = analyser && !audio.paused;
    if (!isPlaying && ts - _lastVizFrame < 200) return;
    if (isPlaying && ts - _lastVizFrame < 32) return;
    _lastVizFrame = ts;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (isPlaying) {
        analyser.getByteFrequencyData(dataArray);
        if (vizMode === 1 && timeData) analyser.getByteTimeDomainData(timeData);
    }

    ctx.fillStyle = _cachedAccent;
    ctx.strokeStyle = _cachedAccent;

    if (vizMode === 0) {
        const bars = 24;
        const barW = (canvas.width / bars) - 3;
        for (let i = 0; i < bars; i++) {
            const val = isPlaying ? dataArray[i] : 14;
            const h = Math.max(4, (val / 255) * canvas.height);
            ctx.fillRect(i * (barW + 3), canvas.height - h, barW, h);
        }
    } else if (vizMode === 1) {
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        const len = timeData ? timeData.length : 64;
        const slice = canvas.width / len;
        for (let i = 0; i < len; i++) {
            const v = isPlaying ? timeData[i] / 128.0 : 1.0;
            const y = (v * canvas.height) / 2;
            if (i === 0) ctx.moveTo(0, y);
            else ctx.lineTo(i * slice, y);
        }
        ctx.stroke();
    } else {
        const bars = 22;
        const barW = (canvas.width / bars) - 3;
        const midY = canvas.height / 2;
        for (let i = 0; i < bars; i++) {
            const val = isPlaying ? dataArray[i] : 14;
            const h = Math.max(4, (val / 255) * (canvas.height * 0.9));
            ctx.fillRect(i * (barW + 3), midY - h / 2, barW, h);
        }
    }
};

// ================= CUSTOM FUTURISTIC MOOD PICKER MODAL =================
const PICKER_MOODS = [
    { val: 'all',        label: '🎵 All' },
    { val: 'chill',      label: '🌊 Chill' },
    { val: 'sad',        label: '🌧️ Sad' },
    { val: 'energetic',  label: '⚡ Energetic' },
    { val: 'focus',      label: '🎯 Focus' },
    { val: 'romantic',   label: '💖 Romantic' },
    { val: 'devotional', label: '🕉️ Devotional' }
];

let _pickerCallback = null;

function ensureMoodPickerDOM() {
    if (document.getElementById('vibeMoodPicker')) return;
    const overlay = document.createElement('div');
    overlay.id = 'vibeMoodPicker';
    overlay.className = 'mood-picker-overlay';
    overlay.innerHTML = `
        <div class="mood-picker-sheet" onclick="event.stopPropagation()">
            <div class="mood-picker-title" id="vibePickerTitle">Select Mood</div>
            <div class="mood-picker-grid" id="vibePickerGrid"></div>
        </div>
    `;
    overlay.addEventListener('click', () => overlay.classList.remove('open'));
    document.body.appendChild(overlay);
}

function openMoodPicker(title, currentVal, includeAll, onSelect) {
    ensureMoodPickerDOM();
    _pickerCallback = onSelect;
    document.getElementById('vibePickerTitle').innerText = title;

    const list = includeAll ? PICKER_MOODS : PICKER_MOODS.filter(m => m.val !== 'all');
    document.getElementById('vibePickerGrid').innerHTML = list.map(m => `
        <button class="mood-pick-opt ${m.val === currentVal ? 'selected' : ''}"
                onclick="selectMoodFromPicker('${m.val}')">${m.label}</button>
    `).join('');

    document.getElementById('vibeMoodPicker').classList.add('open');
}

function selectMoodFromPicker(val) {
    document.getElementById('vibeMoodPicker')?.classList.remove('open');
    if (_pickerCallback) _pickerCallback(val);
}

// 1. Studio ট্যাবের TARGET MOOD ড্রপডাউনকে কাস্টম বাটনে বদলে দেওয়া
(function upgradeStudioMoodSelect() {
    const sel = document.getElementById('uploadMood');
    if (!sel) return;
    sel.style.display = 'none';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'customUploadMoodBtn';
    btn.className = 'cyber-input custom-select-btn';

    function syncLabel() {
        const found = PICKER_MOODS.find(m => m.val === sel.value) || PICKER_MOODS[1];
        btn.innerHTML = `<span>${found.label}</span><span style="color:var(--accent)">▾</span>`;
    }
    syncLabel();

    btn.addEventListener('click', () => {
        openMoodPicker('Target Mood', sel.value, false, (val) => {
            sel.value = val;
            syncLabel();
        });
    });

    sel.parentNode.insertBefore(btn, sel.nextSibling);

    const _origSetMoodSync = setMood;
    setMood = function(mood, chipBtn) {
        _origSetMoodSync(mood, chipBtn);
        if (mood !== 'all') sel.value = mood;
        syncLabel();
    };
})();

// 2. Tracks ট্যাবের প্রতিটি গানের Mood Shift ড্রপডাউনকে কাস্টম বাটনে বদলে দেওয়া
renderTrackList = function() {
    const wrap = document.getElementById('trackList');
    if (!wrap) return;
    const q = (document.getElementById('trackSearch')?.value || '').toLowerCase();
    const list = moodTracks.filter(t => t.name.toLowerCase().includes(q));

    if (list.length === 0) {
        wrap.innerHTML = `<p class="sub-txt" style="text-align:center;margin-top:12px;">No songs here yet. Tap <b>🔄 Scan</b> or add from <b>Studio</b>!</p>`;
        return;
    }

    wrap.innerHTML = list.map(t => {
        const safeId = JSON.stringify(t.id);
        const found = PICKER_MOODS.find(m => m.val === t.mood) || PICKER_MOODS[0];

        return `
        <div class="track-item ${t.id === currentTrackId ? 'playing' : ''}" onclick='playTrackById(${safeId})'>
            <div class="track-left">
                <span>${t.id === currentTrackId ? '🔊' : (t.isDevice ? '📱' : '🎵')}</span>
                <span class="track-name">${t.name}</span>
            </div>
            <div class="track-actions" onclick="event.stopPropagation()">
                <button type="button" class="mood-shift-sel"
                    onclick='openMoodPicker("Move Song to Mood", "${t.mood}", true, (v) => shiftTrackMood(${safeId}, v))'>
                    ${found.label.split(' ')[1] || 'All'} ▾
                </button>
                ${t.isDevice ? '' : `<button class="del-btn" onclick="deleteTrack(${t.id}, event)">✖</button>`}
            </div>
        </div>`;
    }).join('');
};

// ================= BOOT-UP SPLASH + HAPTIC VIBRATION =================
(function runVibeBoot() {
    const boot = document.createElement('div');
    boot.id = 'vibeBootScreen';
    boot.innerHTML = `
        <div class="boot-logo">Vibe<span>OS</span></div>
        <div class="boot-bar-wrap"><div class="boot-bar-fill"></div></div>
        <div class="boot-sub">AUDIO ENGINE ONLINE</div>
    `;
    document.body.appendChild(boot);

    setTimeout(() => {
        boot.classList.add('hide');
        setTimeout(() => boot.remove(), 500);
    }, 1350);
})();

// বাটনে চাপলেই হালকা প্রিমিয়াম ভাইব্রেশন
document.addEventListener('click', (e) => {
    if (e.target.closest('button') && navigator.vibrate) {
        navigator.vibrate(12);
    }
});

// ================= SYNC NEON LASER FILL ON SEEK & VOLUME BARS =================
function syncSliderFill(el) {
    if (!el) return;
    const min = parseFloat(el.min) || 0;
    const max = parseFloat(el.max) || 100;
    const val = parseFloat(el.value) || 0;
    const pct = ((val - min) / (max - min)) * 100;
    el.style.setProperty('--fill', `${pct}%`);
}

if (seekBar) {
    audio.addEventListener('timeupdate', () => syncSliderFill(seekBar));
    seekBar.addEventListener('input', () => syncSliderFill(seekBar));
    syncSliderFill(seekBar);
}

const _volEl = document.getElementById('volBar');
if (_volEl) {
    _volEl.addEventListener('input', () => syncSliderFill(_volEl));
    syncSliderFill(_volEl);
}

// ================= TRIGGER CYBER GLITCH ON MOOD SWITCH + TOUCH SPARK =================
const _origSetMoodGlitch = setMood;
setMood = function(mood, btn) {
    _origSetMoodGlitch(mood, btn);
    const shell = document.querySelector('.app-shell');
    if (shell) {
        shell.classList.remove('cyber-glitch');
        void shell.offsetWidth; // রিস্টার্ট অ্যানিমেশন
        shell.classList.add('cyber-glitch');
    }
};

document.addEventListener('pointerdown', (e) => {
    const spark = document.createElement('div');
    spark.className = 'neon-touch-spark';
    spark.style.left = `${e.clientX}px`;
    spark.style.top = `${e.clientY}px`;
    document.body.appendChild(spark);
    setTimeout(() => spark.remove(), 430);
});

// ================= FIX: UP NEXT CLICK FOR SCANNED PHONE SONGS =================
renderUpNext = function() {
    const wrap = document.getElementById('upNextList');
    if (!wrap) return;

    if (moodTracks.length <= 1) {
        wrap.innerHTML = `<p class="sub-txt" style="text-align:center;margin:4px 0;">Add more songs to this mood to see Up Next queue.</p>`;
        return;
    }

    const currIdx = moodTracks.findIndex(t => t.id === currentTrackId);
    const upcoming = [];
    for (let i = 1; i <= Math.min(3, moodTracks.length - 1); i++) {
        upcoming.push(moodTracks[(currIdx + i) % moodTracks.length]);
    }

    wrap.innerHTML = upcoming.map((t, idx) => `
        <div class="upnext-item" onclick='playTrackById(${JSON.stringify(t.id)})'>
            <span class="upnext-name">${idx + 1}. ${t.name}</span>
            <span class="upnext-tag">PLAY ▶</span>
        </div>
    `).join('');
};