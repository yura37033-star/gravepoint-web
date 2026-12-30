// Замінює штатний Service Worker Godot: той після першого відкриття не зберігає
// рушій і ресурси, тому гра без мережі не запускається.
// Значення в ___ ___ підставляє tools/build_web.py.
const PREFIX = 'gravepoint-11-build-';
const CACHE = PREFIX + '5-eb7a001f';
/** Ім'я файлу → SHA-256. */
const FILES = {
	"index.144x144.png": "da835daa68a93e5999fb9bb0f54a76fac83b93576e95502ea3496732efd75415",
	"index.180x180.png": "2dbceef5b71ea43d0ee573a2f08c236f2b7ede5be90ba43f3d314451a40de59a",
	"index.512x512.png": "960dac4756b671e217abe2beb03de4cfdeb3c7241e06809824eacc924e12f41c",
	"index.apple-touch-icon.png": "2dbceef5b71ea43d0ee573a2f08c236f2b7ede5be90ba43f3d314451a40de59a",
	"index.audio.position.worklet.js": "9563a71ccf01e408b2ca37f5a0c9945a49f03c24971c3c7b88bc0c8f047a74a9",
	"index.audio.worklet.js": "5b476a9c9ce642c0ee4256436d1bc31d9c38f868aca0f9a8e2a57c18d2dec2a3",
	"index.html": "8b24ab3da2827a9f08fa360db9a50e9a512fecf0eca15403250d9426f3914f98",
	"index.icon.png": "960dac4756b671e217abe2beb03de4cfdeb3c7241e06809824eacc924e12f41c",
	"index.js": "c430d0e8fbfdbb756b1809ef7b5bb5a3131325ed100bd23c8ff9f353129bbd16",
	"index.manifest.json": "56726e7ece9a5ef7e41439497fb1d3c846a65354da48126c05d99a749cadcdd4",
	"index.pck": "fc1c3b5a0e9da578d27f84a7f77b84c3bfa7cd68b0af2d86da9332db7a977c5e",
	"index.png": "3cb4495c0b98dfbe4b663cbf2b6836473572339beb66d902367893162a70be0e",
	"index.wasm": "ff9a6dd128625680e56144c68144397c3ae8118f7b4af23ade85e5adee4446e0"
};

/** Завантажує файл і повертає його, лише якщо він із цієї збірки. */
async function download(name) {
	const response = await fetch(name, { cache: 'no-cache' });
	const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
	const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
	// GitHub Pages може ще віддавати файл старої збірки. Тоді лишаємо стару збірку цілою.
	if (hash !== FILES[name]) {
		throw new Error(`${name}: файл не з цієї збірки`);
	}
	return response;
}

/** Відновлює зниклі з кешу файли. Повертає, чи запуститься гра без мережі. */
async function repair() {
	const cache = await caches.open(CACHE);
	const results = await Promise.allSettled(Object.keys(FILES).map(async (name) => {
		if (!await cache.match(name)) {
			await cache.put(name, await download(name));
		}
	}));
	return results.every((result) => result.status === 'fulfilled');
}

self.addEventListener('install', (event) => {
	event.waitUntil((async () => {
		const cache = await caches.open(CACHE);
		// Чекаємо всіх завантажень: інакше запізніле запише файл після очищення.
		const results = await Promise.allSettled(Object.keys(FILES).map(async (name) => {
			await cache.put(name, await download(name));
		}));
		const failed = results.find((result) => result.status === 'rejected');
		if (failed) {
			await caches.delete(CACHE);
			throw failed.reason;
		}
		await self.skipWaiting();
	})());
});

self.addEventListener('activate', (event) => {
	event.waitUntil((async () => {
		// Кеші інших ігор на цьому домені не чіпаємо.
		const old = (await caches.keys()).filter((key) => key.startsWith(PREFIX) && key !== CACHE);
		await Promise.all(old.map((key) => caches.delete(key)));
		await self.clients.claim();
	})());
});

self.addEventListener('fetch', (event) => {
	const url = new URL(event.request.url);
	const scope = self.registration.scope;
	if (!url.href.startsWith(scope)) {
		return;
	}
	const name = (url.origin + url.pathname).slice(scope.length) || 'index.html';
	if (name in FILES) {
		event.respondWith((async () => {
			const cache = await caches.open(CACHE);
			const cached = await cache.match(name);
			if (cached) {
				return cached;
			}
			// Браузер міг викинути файл із кешу. Повертаємо лише файл цієї ж збірки.
			let response;
			try {
				response = await download(name);
			} catch (err) {
				// Можливо, на сервері вже нова збірка: шукаємо її, щоб гра не застрягла.
				event.waitUntil(self.registration.update().catch(() => {}));
				throw err;
			}
			// Не вистачило місця — гра однаково запускається онлайн.
			await cache.put(name, response.clone()).catch(() => {});
			return response;
		})());
	}
});

// Запущена гра питає, чи готова вона до роботи без мережі.
self.addEventListener('message', (event) => {
	if (event.data === 'build?') {
		event.source.postMessage({ build: '5-eb7a001f'.split('-')[0] });
	}
	if (event.data === 'offline?') {
		event.waitUntil(repair().catch(() => false).then((ready) => event.source.postMessage({ offline: ready })));
	}
});
