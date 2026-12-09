import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Layout, Tooltip } from '@douyinfe/semi-ui';
import {
  IconComment,
  IconExit,
  IconGlobeStroke,
  IconInfoCircle,
  IconLock,
  IconMenu,
  IconMoon,
  IconPhone,
  IconServer,
  IconSignal,
  IconSun,
  IconSetting,
} from '@douyinfe/semi-icons';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { clearSession } from '@/services/deviceUbus';
import { maxWidth } from '@/ui/tokens';
import {
  SPRING_DEFAULT,
  SPRING_SHEET,
  SpringValue,
  VelocityTracker,
  project,
  rubberband,
} from '@/ui/fluid';
import { CellularEventsProvider } from '@/modules/cellular/stream';
import IncomingAlerts from '@/modules/alerts/IncomingAlerts';

const { Header, Sider, Content, Footer } = Layout;

type NavItem = {
  path: string;
  label: string;
  icon: React.ReactNode;
};

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: '蜂窝网络',
    items: [
      { path: '/network/info', label: '网络状态', icon: <IconSignal /> },
      { path: '/network/setting', label: '锁频锁小区', icon: <IconLock /> },
      { path: '/network/dial', label: '拨号与接口', icon: <IconGlobeStroke /> },
      { path: '/network/voice', label: '语音通话', icon: <IconPhone /> },
    ],
  },
  {
    title: '通信与设备',
    items: [
      { path: '/sms/center', label: '短信中心', icon: <IconComment /> },
      { path: '/system/info', label: '设备信息', icon: <IconServer /> },
      { path: '/engineering', label: '工程工具', icon: <IconSetting /> },
      { path: '/at', label: '关于设备', icon: <IconInfoCircle /> },
    ],
  },
];

const PAGE_META: Record<string, { title: string; desc: string }> = {
  '/network/info': { title: '网络状态', desc: '实时信号、载波聚合与吞吐遥测' },
  '/network/setting': { title: '锁频锁小区', desc: '频段控制、单小区锁定与白名单' },
  '/network/dial': { title: '拨号与接口', desc: '蜂窝承载、地址分配与链路状态' },
  '/network/voice': { title: '语音通话', desc: '呼叫控制、拨号键盘与 IMS 状态' },
  '/system/info': { title: '设备信息', desc: '硬件负载、基带版本与无线射频' },
  '/sms/center': { title: '短信中心', desc: '收发短信与 SIM 存储管理' },
  '/engineering': { title: '工程工具', desc: '基带查询、射频设置与在线扫小区' },
  '/at': { title: '关于设备', desc: '接口架构与本机服务说明' },
};

const DeviceLayout: React.FC<{ onLogout: () => void }> = ({ onLogout }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useMediaQuery(maxWidth('sm'));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [indicatorReady, setIndicatorReady] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem('theme-mode');
    const isDark = saved === 'dark' || document.body.getAttribute('theme-mode') === 'dark';
    if (isDark) document.body.setAttribute('theme-mode', 'dark');
    else document.body.removeAttribute('theme-mode');
    return isDark;
  });

  const siderWrapRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const mainWrapRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const navIndicatorRef = useRef<HTMLDivElement>(null);
  const navSpringY = useRef<SpringValue | null>(null);
  const navSpringH = useRef<SpringValue | null>(null);
  const navInitialized = useRef(false);

  const drawerSpring = useRef<SpringValue | null>(null);
  const drawerWidthRef = useRef(256);
  const dragState = useRef<{
    active: boolean;
    committed: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startValue: number;
    tracker: VelocityTracker;
  }>({
    active: false,
    committed: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startValue: -256,
    tracker: new VelocityTracker(),
  });

  const page = PAGE_META[location.pathname] || { title: '设备管理', desc: 'RG620T 5G CPE' };

  const applyDrawerFrame = useCallback((x: number) => {
    const w = drawerWidthRef.current || 256;
    const sider = siderWrapRef.current?.querySelector<HTMLElement>('.app-sider--mobile');
    if (sider) {
      sider.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
    }
    const progress = Math.max(0, Math.min(1, 1 + x / w));
    if (scrimRef.current) {
      scrimRef.current.style.opacity = progress.toFixed(3);
    }
    const main = mainWrapRef.current?.querySelector<HTMLElement>('.app-main');
    if (main) {
      if (progress > 0.001) {
        const scale = 1 - progress * 0.015;
        main.style.transform = `scale(${scale.toFixed(4)})`;
      } else {
        main.style.transform = '';
      }
    }
  }, []);

  // 桌面端导航弹簧滑块
  useLayoutEffect(() => {
    const nav = navRef.current;
    const indicator = navIndicatorRef.current;
    if (!nav || !indicator) return;

    const updateIndicatorStyle = () => {
      const y = navSpringY.current?.value ?? 0;
      const h = navSpringH.current?.value ?? 38;
      indicator.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
      indicator.style.height = `${h.toFixed(2)}px`;
    };

    if (!navSpringY.current) {
      navSpringY.current = new SpringValue(0, updateIndicatorStyle, SPRING_DEFAULT);
      navSpringH.current = new SpringValue(38, updateIndicatorStyle, SPRING_DEFAULT);
    }

    const syncPosition = (immediate: boolean) => {
      const activeBtn = nav.querySelector<HTMLElement>('.app-nav-item.is-active');
      if (!activeBtn) return;
      const navRect = nav.getBoundingClientRect();
      const btnRect = activeBtn.getBoundingClientRect();
      const targetY = btnRect.top - navRect.top + nav.scrollTop;
      const targetH = btnRect.height;
      if (immediate || !navInitialized.current) {
        navSpringY.current?.jump(targetY);
        navSpringH.current?.jump(targetH);
        navInitialized.current = true;
        setIndicatorReady(true);
      } else {
        navSpringY.current?.animateTo(targetY);
        navSpringH.current?.animateTo(targetH);
      }
    };

    syncPosition(!navInitialized.current);
    const onResize = () => syncPosition(true);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [location.pathname, isMobile]);

  useEffect(() => {
    return () => {
      navSpringY.current?.stop();
      navSpringH.current?.stop();
      drawerSpring.current?.stop();
    };
  }, []);

  // 移动端抽屉物理弹簧初始化与开关同步
  useEffect(() => {
    if (!isMobile) {
      drawerSpring.current?.stop();
      setDrawerVisible(false);
      setMobileOpen(false);
      const main = mainWrapRef.current?.querySelector<HTMLElement>('.app-main');
      if (main) main.style.transform = '';
      const sider = siderWrapRef.current?.querySelector<HTMLElement>('.app-sider');
      if (sider) sider.style.transform = '';
      return;
    }

    const sider = siderWrapRef.current?.querySelector<HTMLElement>('.app-sider--mobile');
    if (sider && sider.offsetWidth > 0) {
      drawerWidthRef.current = sider.offsetWidth;
    }

    if (!drawerSpring.current) {
      drawerSpring.current = new SpringValue(-drawerWidthRef.current, applyDrawerFrame, SPRING_SHEET);
    }

    const w = drawerWidthRef.current;
    if (mobileOpen) {
      setDrawerVisible(true);
      drawerSpring.current.animateTo(0, { config: SPRING_SHEET });
    } else {
      drawerSpring.current.animateTo(-w, {
        config: SPRING_SHEET,
        onRest: () => setDrawerVisible(false),
      });
    }
  }, [isMobile, mobileOpen, applyDrawerFrame]);

  useEffect(() => setMobileOpen(false), [location.pathname]);

  // Apple 滚动感知顶栏：位于顶部时通透融合，滚动经过内容后浮现毛玻璃与细分隔线
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const beginDrawerDrag = useCallback(
    (event: React.PointerEvent<HTMLElement>, fromEdge: boolean) => {
      if (!isMobile || event.button > 0) return;
      const sider = siderWrapRef.current?.querySelector<HTMLElement>('.app-sider--mobile');
      if (sider && sider.offsetWidth > 0) {
        drawerWidthRef.current = sider.offsetWidth;
      }
      const w = drawerWidthRef.current;
      if (!drawerSpring.current) {
        drawerSpring.current = new SpringValue(-w, applyDrawerFrame, SPRING_SHEET);
      }
      // 随时打断正在飞行中的弹簧，继承当前屏幕上真实位置
      drawerSpring.current.stop();
      const currentX = fromEdge && !mobileOpen ? -w : drawerSpring.current.value;
      dragState.current = {
        active: true,
        committed: false,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startValue: currentX,
        tracker: new VelocityTracker(),
      };
      dragState.current.tracker.reset(currentX);
    },
    [isMobile, mobileOpen, applyDrawerFrame],
  );

  const moveDrawerDrag = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const drag = dragState.current;
      if (!drag.active || drag.pointerId !== event.pointerId) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;

      // 10px 方向迟滞：区分水平手势与纵向滚动
      if (!drag.committed) {
        if (Math.hypot(dx, dy) < 10) return;
        if (Math.abs(dy) > Math.abs(dx)) {
          drag.active = false;
          return;
        }
        drag.committed = true;
        setDrawerVisible(true);
        event.currentTarget.setPointerCapture(event.pointerId);
      }

      const w = drawerWidthRef.current;
      let nextX = drag.startValue + dx;
      if (nextX > 0) {
        // 右边缘橡皮筋阻尼
        nextX = rubberband(nextX, w, 0.35);
      } else if (nextX < -w) {
        nextX = -w;
      }

      drag.tracker.add(nextX);
      drawerSpring.current?.jump(nextX);
    },
    [],
  );

  const endDrawerDrag = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const drag = dragState.current;
      if (!drag.active || drag.pointerId !== event.pointerId) return;
      drag.active = false;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      if (!drag.committed) return;

      const w = drawerWidthRef.current;
      const spring = drawerSpring.current;
      if (!spring) return;

      const v = drag.tracker.velocity();
      // Apple 官方动量投影：按松手速度预测惯性落点决定展开或关闭
      const projectedX = spring.value + project(v, 0.998);
      const shouldOpen = projectedX > -w * 0.5;
      setMobileOpen(shouldOpen);
      spring.animateTo(shouldOpen ? 0 : -w, {
        velocity: v,
        config: SPRING_SHEET,
        onRest: shouldOpen ? undefined : () => setDrawerVisible(false),
      });
    },
    [],
  );

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    if (next) document.body.setAttribute('theme-mode', 'dark');
    else document.body.removeAttribute('theme-mode');
    localStorage.setItem('theme-mode', next ? 'dark' : 'light');
  };

  return (
    <CellularEventsProvider>
    <Layout className="app-shell">
      <div ref={siderWrapRef} className="app-sider-wrap">
      <Sider
        className={[
          'app-sider',
          isMobile ? 'app-sider--mobile' : '',
          isMobile && (mobileOpen || drawerVisible) ? 'app-sider--open' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div
          className="app-sider-inner"
          onPointerDown={(e) => beginDrawerDrag(e, false)}
          onPointerMove={moveDrawerDrag}
          onPointerUp={endDrawerDrag}
          onPointerCancel={endDrawerDrag}
        >
          <div className="app-brand">
            <div className="app-brand-mark">
              <img src="/rg620/logo.svg" alt="RG620T" />
            </div>
            <div className="app-brand-copy">
              <div className="app-brand-title">RG620T</div>
              <div className="app-brand-sub">5G CPE · MT6990</div>
            </div>
          </div>

          <nav
            ref={navRef}
            className={`app-nav${indicatorReady ? ' app-nav--fluid' : ''}`}
            aria-label="主导航"
          >
            <div
              ref={navIndicatorRef}
              className={`app-nav-indicator${indicatorReady ? ' is-ready' : ''}`}
              aria-hidden="true"
            />
            {NAV_GROUPS.map((group) => (
              <div className="app-nav-group" key={group.title}>
                <div className="app-nav-group-label">{group.title}</div>
                <div className="app-nav-list">
                  {group.items.map((item) => {
                    const active = location.pathname === item.path;
                    return (
                      <button
                        type="button"
                        key={item.path}
                        className={`app-nav-item${active ? ' is-active' : ''}`}
                        aria-current={active ? 'page' : undefined}
                        onClick={() => {
                          navigate(item.path);
                          setMobileOpen(false);
                        }}
                      >
                        <span className="app-nav-icon" aria-hidden="true">
                          {item.icon}
                        </span>
                        <span className="app-nav-label">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          <div className="app-sider-footer">
            <div className="sider-status-card">
              <span className="status-dot ok" aria-hidden="true" />
              <div className="sider-status-copy">
                <div className="sider-status-title">dlink-cellular</div>
                <div className="sider-status-sub">本机 ubus 接口已连接</div>
              </div>
            </div>
          </div>
        </div>
      </Sider>
      </div>

      {isMobile && !drawerVisible ? (
        <div
          className="app-edge-swipe-zone"
          aria-hidden="true"
          onPointerDown={(e) => beginDrawerDrag(e, true)}
          onPointerMove={moveDrawerDrag}
          onPointerUp={endDrawerDrag}
          onPointerCancel={endDrawerDrag}
        />
      ) : null}

      {isMobile && drawerVisible ? (
        <div
          ref={scrimRef}
          className="app-scrim"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
          onPointerDown={(e) => beginDrawerDrag(e, false)}
          onPointerMove={moveDrawerDrag}
          onPointerUp={endDrawerDrag}
          onPointerCancel={endDrawerDrag}
        />
      ) : null}

      <div ref={mainWrapRef} className="app-main-wrap">
      <Layout className="app-main app-main--device">
        <Header className={`app-header${scrolled ? ' is-scrolled' : ''}`}>
          <div className="app-header-left">
            {isMobile ? (
              <Button
                className="app-icon-button"
                theme="borderless"
                icon={<IconMenu />}
                onClick={() => setMobileOpen((value) => !value)}
                aria-label={mobileOpen ? '关闭导航' : '打开导航'}
              />
            ) : null}
            <div className="app-header-title">
              <h1 className="app-header-name">{page.title}</h1>
              <span className="app-header-desc">{page.desc}</span>
            </div>
          </div>
          <div className="app-header-right">
            <span className="at-status at-status--connected" title="数据来自本机 dlink-cellular" role="status">
              <span className="status-dot ok" aria-hidden="true" />
              <span className="at-status-label at-status-label--full">本机接口</span>
              <span className="at-status-label at-status-label--compact">在线</span>
            </span>
            <Tooltip content={dark ? '切换到浅色模式' : '切换到深色模式'}>
              <Button
                className="app-icon-button"
                theme="borderless"
                icon={dark ? <IconSun /> : <IconMoon />}
                onClick={toggleTheme}
                aria-label="切换主题"
              />
            </Tooltip>
            <Tooltip content="退出登录">
              <Button
                className="app-icon-button"
                theme="borderless"
                icon={<IconExit />}
                onClick={() => {
                  clearSession();
                  onLogout();
                }}
                aria-label="退出登录"
              />
            </Tooltip>
          </div>
        </Header>
        <Content className="app-content">
          <div key={location.pathname} className="app-route-view">
            <Outlet />
          </div>
        </Content>
        <Footer className="app-footer">RG620T · DWR-BE7200G · 蜂窝数据来自本机接口</Footer>
      </Layout>
      </div>
      <IncomingAlerts />
    </Layout>
    </CellularEventsProvider>
  );
};

export default DeviceLayout;
