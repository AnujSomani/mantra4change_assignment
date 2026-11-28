import {
  Activity,
  BarChart3,
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { useState, useId, type ReactNode } from "react";
import { NavLink } from "react-router-dom";

const preference = "pbl.sidebar.collapsed";
export function Sidebar({
  query = "",
  children,
}: {
  query?: string;
  children?: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(preference) === "true";
    } catch {
      return false;
    }
  });
  const controls = useId();
  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  function toggle() {
    setCollapsed(!collapsed);
    try {
      localStorage.setItem(preference, String(!collapsed));
    } catch {
      /* Storage can be disabled by the browser. */
    }
  }
  const params = new URLSearchParams(query);
  const month = params.get("month");
  const monthQuery = month ? new URLSearchParams({ month }).toString() : "";
  const links = [
    {
      path: "/",
      label: "Program review",
      icon: LayoutDashboard,
      search: query,
    },
    {
      path: "/monthly-review",
      label: "Monthly review",
      icon: CalendarDays,
      search: query,
    },
    {
      path: "/review-chat",
      label: "Review chat",
      icon: MessageSquare,
      search: query,
    },
    {
      path: "/grants",
      label: "Grant Assistant",
      icon: ClipboardList,
      search: monthQuery,
    },
    {
      path: "/data-health",
      label: "Data health",
      icon: Activity,
      search: query,
    },
  ];
  return (
    <aside className="sidebar" data-collapsed={collapsed}>
      <div className="brand">
        <span className="brand-icon" role="img" aria-label="PBL Intelligence">
          <BarChart3 size={23} aria-hidden="true" />
        </span>
        <div className="brand-name">
          <strong>PBL Intelligence</strong>
          <span>Mantra4Change</span>
        </div>
      </div>
      <div className="sidebar-body" id={controls}>
        <nav className="sidebar-nav" aria-label="Workspace">
          {links.map(({ path, label, icon: Icon, search }) => (
            <NavLink
              key={path}
              end
              aria-label={label}
              title={collapsed ? label : undefined}
              to={{ pathname: path, search }}
            >
              <Icon size={17} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div hidden={collapsed}>{children}</div>
      </div>
      <div className="sidebar-footer">
        <button
          className="sidebar-switch"
          type="button"
          onClick={toggle}
          aria-label={label}
          title={label}
          aria-expanded={!collapsed}
          aria-controls={controls}
        >
          <Icon size={18} aria-hidden="true" />
          <span>{collapsed ? "Expand" : label}</span>
        </button>
      </div>
    </aside>
  );
}
