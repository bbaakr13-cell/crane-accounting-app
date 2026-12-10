import { BakrBottomNav } from './BakrBottomNav';
import { ReactNode, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Menu,
  LayoutGrid,
  Bell,
  Settings,
  X,
  Home,
  Users,
  Truck,
  FileBarChart,
  Receipt,
  CalendarClock,
  Calculator,
  UserRound,
  Info,
  DatabaseBackup,
  ChevronLeft,
  Plus,
} from 'lucide-react';

type AppLayoutProps = {
  children: ReactNode;
  showHeader?: boolean;
  showBottomNav?: boolean;
};

export function AppLayout({
  children,
  showHeader = true,
  showBottomNav = true,
}: AppLayoutProps) {
  const navigate = useNavigate();
  const location = useLocation();

  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  

  const menuItems = [
    {label:'الرئيسية',icon:Home,path:'/'},
    {label:'جميع الأقسام',icon:LayoutGrid,path:'/?tools=1'},
    {label:'المعدات',icon:Truck,path:'/equipment'},
    {label:'السائقون والمشغلون',icon:UserRound,path:'/drivers'},
    {label:'العملاء',icon:Users,path:'/customers'},
    {label:'الحسابات والتقارير',icon:FileBarChart,path:'/reports'},
    {label:'الإعدادات',icon:Settings,path:'/settings'},
  ];

  const goTo = (path: string) => {
    setMenuOpen(false);
    setNotificationsOpen(false);
    navigate(path);
  };

  const isActive = (path: string) => {
    if (path === '/?tools=1') return location.pathname==='/'&&new URLSearchParams(location.search).get('tools')==='1';
    if (path === '/') return location.pathname==='/'&&new URLSearchParams(location.search).get('tools')!=='1';

    return (location.pathname===path||location.pathname.startsWith(path+'/'));
  };


  return (
    <div
      dir="rtl"
      className="min-h-screen text-white"
      style={{
        background:
          'linear-gradient(180deg, #07101f 0%, #050b16 45%, #030811 100%)',
      }}
    >
      {/* =========================
          الهيدر الاحترافي
      ========================== */}

      {showHeader && (
        <header
          className="sticky top-0 z-40"
          style={{
            background:
              'linear-gradient(180deg, rgba(5,14,28,0.995) 0%, rgba(7,16,31,0.965) 100%)',
            backdropFilter: 'blur(20px)',
            borderBottom:
              '1px solid rgba(245,158,11,0.12)',
            boxShadow:
              '0 8px 28px rgba(0,0,0,0.22)',
          }}
        >
          <div
            className="px-4 pb-3.5"
            style={{
              paddingTop:
                'calc(env(safe-area-inset-top, 0px) + 11px)',
            }}
          >
            <div className="flex items-center justify-between gap-2">

              {/* يمين - القائمة */}
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                className="w-12 h-12 rounded-[18px] flex items-center justify-center active:scale-95 transition-transform shrink-0"
                style={{
                  background:
                    'linear-gradient(145deg, rgba(255,255,255,0.075), rgba(255,255,255,0.018))',
                  border:
                    '1px solid rgba(148,163,184,0.15)',
                  boxShadow:
                    '0 8px 24px rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.03)',
                }}
                aria-label="القائمة"
              >
                <Menu
                  className="w-6 h-6 text-white"
                  strokeWidth={2.2}
                />
              </button>

              {/* الوسط - هوية التطبيق الجديدة */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-center gap-2.5">

                  <div
                    className="relative w-12 h-12 rounded-[16px] overflow-hidden shrink-0"
                    style={{
                      background:
                        'linear-gradient(145deg,rgba(245,158,11,0.13),rgba(59,130,246,0.06))',
                      border:
                        '1px solid rgba(245,158,11,0.34)',
                      boxShadow:
                        '0 0 0 1px rgba(255,255,255,0.025), 0 8px 24px rgba(245,158,11,0.17)',
                    }}
                  >
                    <svg viewBox="0 0 64 64" className="w-full h-full p-1" aria-label="BAKR PRO" role="img"><defs><linearGradient id="bakrGold" x2="1" y2="1"><stop stopColor="#fff0b0"/><stop offset="1" stopColor="#c58a26"/></linearGradient></defs><path d="M9 49V13h16c12 0 16 13 7 18 12 5 8 18-4 18H9zm8-29v9h9c6 0 6-9 0-9zm0 16v6h11c5 0 5-6 0-6z" fill="url(#bakrGold)"/><path d="M39 12h15v19l-5 5v5c0 8-12 8-12 0" fill="none" stroke="#eac56b" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-baseline gap-1.5">
                      <h1 className="text-[17px] leading-tight font-black tracking-[0.08em] text-white whitespace-nowrap">
                        BAAKR
                      </h1>

                      <span
                        className="text-[17px] leading-tight font-black tracking-[0.06em] whitespace-nowrap"
                        style={{
                          background:
                            'linear-gradient(180deg,#fde68a,#f59e0b)',
                          WebkitBackgroundClip:
                            'text',
                          WebkitTextFillColor:
                            'transparent',
                        }}
                      >
                        PRO
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 mt-1">
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{
                          background: '#f59e0b',
                          boxShadow:
                            '0 0 8px rgba(245,158,11,.65)',
                        }}
                      />

                      <p className="text-[10px] text-slate-400 whitespace-nowrap">
                        إدارة حسابات الكرينات
                      </p>
                    </div>
                  </div>

                </div>
              </div>

              {/* يسار - التنبيهات والإعدادات */}
              <div className="flex items-center gap-2 shrink-0">

                <button
                  type="button"
                  onClick={() =>
                    navigate('/command-center')
                  }
                  className="relative w-11 h-11 rounded-[16px] flex items-center justify-center active:scale-95 transition-transform"
                  style={{
                    background:
                      'linear-gradient(145deg,rgba(255,255,255,0.055),rgba(255,255,255,0.018))',
                    border:
                      '1px solid rgba(148,163,184,0.12)',
                    boxShadow:
                      '0 6px 18px rgba(0,0,0,.18)',
                  }}
                  aria-label="التنبيهات"
                >
                  <Bell
                    className="w-5 h-5 text-slate-100"
                    strokeWidth={2}
                  />

                  <span
                    className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full"
                    style={{
                      background: '#f59e0b',
                      border: '2px solid #07101f',
                      boxShadow:
                        '0 0 10px rgba(245,158,11,0.7)',
                    }}
                  />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    navigate('/settings')
                  }
                  className="w-11 h-11 rounded-[16px] flex items-center justify-center active:scale-95 transition-transform"
                  style={{
                    background:
                      'linear-gradient(145deg,rgba(255,255,255,0.055),rgba(255,255,255,0.018))',
                    border:
                      '1px solid rgba(148,163,184,0.12)',
                    boxShadow:
                      '0 6px 18px rgba(0,0,0,.18)',
                  }}
                  aria-label="الإعدادات"
                >
                  <Settings
                    className="w-5 h-5 text-slate-100"
                    strokeWidth={2}
                  />
                </button>

              </div>

            </div>
          </div>
        </header>
      )}

      {/* =========================
          محتوى التطبيق
      ========================== */}

      <main
        className={
          showBottomNav
            ? 'px-4 pt-4 pb-32'
            : 'px-4 pt-4 pb-8'
        }
      >
        <div className="w-full max-w-3xl mx-auto">
          {children}
        </div>
      </main>

      {/* =========================
          القائمة الجانبية
      ========================== */}

      {menuOpen && (
        <div className="fixed inset-0 z-[10000]">

          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 bg-black/75"
            style={{
              backdropFilter: 'blur(4px)',
            }}
            aria-label="إغلاق القائمة"
          />

          <aside
            className="absolute top-0 right-0 h-full w-[86%] max-w-[350px] overflow-y-auto shadow-2xl"
            style={{
              background:
                'linear-gradient(180deg, #0b1729 0%, #07101f 55%, #040b15 100%)',
              borderLeft:
                '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <div
              className="p-5"
              style={{
                paddingTop:
                  'calc(env(safe-area-inset-top, 0px) + 22px)',
              }}
            >

              {/* هوية القائمة */}
              <div
                className="rounded-[26px] p-4 mb-5"
                style={{
                  background:
                    'linear-gradient(135deg, rgba(245,158,11,0.10), rgba(59,130,246,0.035))',
                  border:
                    '1px solid rgba(245,158,11,0.18)',
                  boxShadow:
                    '0 12px 34px rgba(0,0,0,.20)',
                }}
              >
                <div className="flex items-center justify-between">

                  <div className="flex items-center gap-3">

                    <div
                      className="w-14 h-14 rounded-[18px] overflow-hidden shrink-0"
                      style={{
                        border:
                          '1px solid rgba(245,158,11,0.34)',
                        boxShadow:
                          '0 8px 24px rgba(245,158,11,0.16)',
                      }}
                    >
                      <svg viewBox="0 0 64 64" className="w-full h-full p-1" aria-label="BAKR PRO" role="img"><defs><linearGradient id="bakrGold" x2="1" y2="1"><stop stopColor="#fff0b0"/><stop offset="1" stopColor="#c58a26"/></linearGradient></defs><path d="M9 49V13h16c12 0 16 13 7 18 12 5 8 18-4 18H9zm8-29v9h9c6 0 6-9 0-9zm0 16v6h11c5 0 5-6 0-6z" fill="url(#bakrGold)"/><path d="M39 12h15v19l-5 5v5c0 8-12 8-12 0" fill="none" stroke="#eac56b" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/></svg>
                    </div>

                    <div>
                      <div className="flex items-baseline gap-1.5">
                        <h2 className="text-lg font-black text-white">
                          BAAKR
                        </h2>

                        <span className="text-lg font-black text-amber-400">
                          PRO
                        </span>
                      </div>

                      <p className="text-[10px] text-slate-400 mt-1">
                        نظام إدارة حسابات الكرينات
                      </p>
                    </div>

                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setMenuOpen(false)
                    }
                    className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center active:scale-95"
                  >
                    <X className="w-5 h-5" />
                  </button>

                </div>
              </div>

              <p className="text-xs text-slate-400 mb-3">روابط أساسية · بقية الأدوات في جميع الأقسام</p>
              {/* عناصر القائمة */}
              <div className="space-y-2">

                {menuItems.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.path);

                  return (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() =>
                        goTo(item.path)
                      }
                      className="w-full flex items-center justify-between p-3 rounded-2xl text-right active:scale-[0.98] transition-all"
                      style={{
                        background: active
                          ? 'linear-gradient(135deg, rgba(245,158,11,0.15), rgba(245,158,11,0.05))'
                          : 'rgba(255,255,255,0.025)',

                        border: active
                          ? '1px solid rgba(245,158,11,0.20)'
                          : '1px solid rgba(255,255,255,0.055)',
                      }}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className="w-10 h-10 rounded-xl flex items-center justify-center"
                          style={{
                            background: active
                              ? 'rgba(245,158,11,0.16)'
                              : 'rgba(255,255,255,0.04)',
                          }}
                        >
                          <Icon
                            className={
                              active
                                ? 'w-5 h-5 text-amber-400'
                                : 'w-5 h-5 text-slate-400'
                            }
                          />
                        </div>

                        <span
                          className={
                            active
                              ? 'text-sm font-bold text-white'
                              : 'text-sm font-semibold text-slate-200'
                          }
                        >
                          {item.label}
                        </span>
                      </div>

                      <ChevronLeft
                        className="w-4 h-4 text-slate-600"
                      />
                    </button>
                  );
                })}

              </div>

              <div className="mt-7 pt-5 border-t border-white/10 text-center">
                <p className="text-xs font-bold text-slate-400">
                  BAAKR PRO
                </p>

                <p className="text-[10px] text-slate-600 mt-1">
                  إدارة أعمالك بشكل أسهل وأسرع
                </p>
              </div>

            </div>
          </aside>
        </div>
      )}

      {/* =========================
          نافذة التنبيهات
      ========================== */}

      {notificationsOpen && (
        <div
          className="fixed inset-0 z-[10000] flex items-start justify-center px-4"
          style={{
            paddingTop:
              'calc(env(safe-area-inset-top, 0px) + 85px)',
          }}
        >
          <button
            type="button"
            onClick={() =>
              setNotificationsOpen(false)
            }
            className="absolute inset-0 bg-black/75"
            style={{
              backdropFilter: 'blur(4px)',
            }}
            aria-label="إغلاق التنبيهات"
          />

          <div
            className="relative w-full max-w-md rounded-[28px] p-5 shadow-2xl"
            style={{
              background:
                'linear-gradient(180deg, #101d31 0%, #081322 100%)',
              border:
                '1px solid rgba(255,255,255,0.09)',
            }}
          >
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-3">
                <div
                  className="w-11 h-11 rounded-2xl flex items-center justify-center"
                  style={{
                    background:
                      'rgba(245,158,11,0.12)',
                  }}
                >
                  <Bell className="w-5 h-5 text-amber-400" />
                </div>

                <div>
                  <h3 className="text-base font-black">
                    التنبيهات
                  </h3>

                  <p className="text-[11px] text-slate-400 mt-0.5">
                    مركز تنبيهات BAAKR PRO
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  setNotificationsOpen(false)
                }
                className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              className="rounded-2xl p-6 text-center"
              style={{
                background:
                  'rgba(255,255,255,0.025)',
                border:
                  '1px solid rgba(255,255,255,0.06)',
              }}
            >
              <div
                className="w-14 h-14 mx-auto rounded-2xl flex items-center justify-center mb-3"
                style={{
                  background:
                    'rgba(255,255,255,0.04)',
                }}
              >
                <Bell className="w-7 h-7 text-slate-500" />
              </div>

              <p className="text-sm font-bold text-white">
                لا توجد تنبيهات جديدة
              </p>

              <p className="text-xs text-slate-500 mt-2">
                ستظهر هنا التنبيهات المهمة الخاصة بحساباتك
              </p>
            </div>

          </div>
        </div>
      )}


      {/* =========================
          شريط التنقل السفلي
      ========================== */}

      {showBottomNav && <BakrBottomNav/>}

    </div>
  );
}
