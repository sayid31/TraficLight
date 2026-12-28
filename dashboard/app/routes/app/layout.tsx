import { frameInfo } from '@server/app-info';
import { requireUser } from '@server/guard';
import { isAdminRole, ROLES } from '@server/permissions';
import { getSidebarCollapsed } from '@server/sidebar';
import {
  FiEdit3,
  FiFilm,
  FiLayers,
  FiMonitor,
  FiSliders,
  FiTerminal,
  FiUsers,
} from 'react-icons/fi';
import { Outlet } from 'react-router';
import { AppFrame, type NavItem } from '~/components/AppFrame';
import { AreaErrorBoundary } from '~/components/errors/AreaErrorBoundary';
import type { AppContext } from '~/lib/app-context';
import type { Route } from './+types/layout';

export function meta(_: Route.MetaArgs) {
  return [{ title: 'Pemantau Lalu Lintas — Traffic Light' }];
}

const NAV: NavItem[] = [
  { to: '/app', label: 'Kamera', icon: FiLayers },
  { to: '/app/pantau', label: 'Layar pantau', icon: FiMonitor },
  { to: '/app/penanda', label: 'Editor penanda', icon: FiEdit3, matchPrefix: true },
  { to: '/app/latih', label: 'Latih', icon: FiFilm },
  { to: '/app/simulasi', label: 'Simulasi', icon: FiSliders },
  { to: '/app/pengguna', label: 'Pengguna', icon: FiUsers },
  { to: '/app/server-log', label: 'Server log', icon: FiTerminal },
];

/** Menu khusus super-admin (penegakan tetap di loader dan endpoint). */
const KHUSUS_SUPER_ADMIN = new Set([
  '/app/penanda',
  '/app/latih',
  '/app/simulasi',
  '/app/server-log',
]);
/** Menu khusus admin dan super-admin. */
const KHUSUS_ADMIN = new Set(['/app/pengguna']);

/** Editor penanda hanya super-admin; Pengguna admin dan super-admin; peran lain tidak melihat menunya. */
const navFor = (role: string): NavItem[] =>
  NAV.filter(
    (n) =>
      (!KHUSUS_SUPER_ADMIN.has(n.to) || role === ROLES.SUPER_ADMIN) &&
      (!KHUSUS_ADMIN.has(n.to) || isAdminRole(role)),
  );

const BADGE_COLOR: Record<string, string> = {
  user: 'gray',
  admin: 'blue',
  'super-admin': 'grape',
};

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireUser(request);
  return { ...auth, collapsed: getSidebarCollapsed(request), ...(await frameInfo()) };
}

function Frame({
  data,
  children,
}: {
  data: Route.ComponentProps['loaderData'];
  children: React.ReactNode;
}) {
  return (
    <AppFrame
      navItems={navFor(data.role)}
      role={data.role}
      user={data.user}
      badgeColor={BADGE_COLOR[data.role] ?? 'gray'}
      consoleLabel="Pemantau lalu lintas"
      env={data.env}
      branding={data.branding}
      maintenance={data.maintenance}
      initialCollapsed={data.collapsed}
    >
      {children}
    </AppFrame>
  );
}

export default function AppLayout({ loaderData }: Route.ComponentProps) {
  const ctx: AppContext = { user: loaderData.user, role: loaderData.role };
  return (
    <Frame data={loaderData}>
      <Outlet context={ctx} />
    </Frame>
  );
}

export function ErrorBoundary({ error, loaderData }: Route.ErrorBoundaryProps) {
  return (
    <AreaErrorBoundary error={error} homePath="/app" homeLabel="Ke app">
      {loaderData ? (node) => <Frame data={loaderData}>{node}</Frame> : undefined}
    </AreaErrorBoundary>
  );
}
