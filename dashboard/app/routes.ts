import { index, layout, type RouteConfig, route } from '@react-router/dev/routes';

export default [
  // Landing makuro (routes/home.tsx) tidak didaftarkan; '/' hanya mengalihkan ke /app atau /login.
  index('routes/beranda.tsx'),
  route('login', 'routes/login.tsx'),
  // Post-auth resolver: sends a logged-in user to their role's home.
  route('go', 'routes/go.tsx'),
  // Signed-in but banned users land here (see server/guard.ts).
  route('banned', 'routes/banned.tsx'),
  // Email tidak ada di daftar izin (atau izin dicabut), atau galat login dari Better Auth.
  route('tidak-diizinkan', 'routes/tidak-diizinkan.tsx'),
  // Strict per-role areas. Each layout guards its role; children inherit it.
  // Product area (any signed-in role). New product pages go here, not under /dev or /dashboard.
  layout('routes/app/layout.tsx', [
    route('app', 'routes/app/home.tsx'),
    route('app/kamera/:id', 'routes/app/kamera.tsx'),
    // Editor penanda: khusus super-admin (guard requireAnyRole di loader).
    route('app/penanda/:id?', 'routes/app/penanda.tsx'),
    // Alat latih (rekam klip CCTV): khusus super-admin (guard requireAnyRole di loader).
    route('app/latih', 'routes/app/latih.tsx'),
    // Simulasi lampu SUMO: khusus super-admin (guard requireAnyRole di loader).
    route('app/simulasi', 'routes/app/simulasi.tsx'),
    // Server log (baca-saja): khusus super-admin (guard requireAnyRole di loader).
    route('app/server-log', 'routes/app/server-log.tsx'),
    // Kelola pengguna (daftar izin): admin dan super-admin (guard requireAnyRole di loader).
    route('app/pengguna', 'routes/app/pengguna.tsx'),
    // Tautan lama (menu CCTV digabung ke halaman Kamera): alihkan ke /app.
    route('app/cctv', 'routes/app/cctv.tsx'),
    route('app/pantau', 'routes/app/pantau.tsx'),
    // Layar pantau per simpang (S6): live semua kaki + ringkasan; semua peran yang login.
    route('app/pantau/:simpangId', 'routes/app/pantau-simpang.tsx'),
    // Tautan lama (nama fitur dulu "briefing"): alihkan ke /app/pantau.
    route('app/briefing', 'routes/app/briefing-lama.tsx'),
    // Dimatikan (B-ringan SQLite): route('profile', 'routes/app/profile.tsx'),
  ]),
  // Dimatikan (B-ringan SQLite, lihat dashboard/README.md): area /dashboard dan konsol /dev/*.
  // layout('routes/admin/layout.tsx', [route('dashboard', 'routes/admin/dashboard.tsx')]),
  // layout('routes/super/layout.tsx', [ route('dev', ...), ... ]),
] satisfies RouteConfig;
