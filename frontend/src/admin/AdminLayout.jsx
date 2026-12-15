import React, { useEffect, useRef, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  BarChart3,
  CalendarClock,
  ChevronDown,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { clearAdminSession, getAdminUser } from "./services/adminApi";
import { useSidebarDrawer } from "../hooks/useSidebarDrawer";
import "../trainer/trainer.css";
import "./admin.css";

const ADMIN_NAV_ITEMS = [
  { to: "/admin", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/admin/batches", label: "Batches", icon: Layers },
  { to: "/admin/trainers", label: "Trainers", icon: UserCog },
  { to: "/admin/learners", label: "Learners", icon: Users },
  { to: "/admin/leaves", label: "Leave & Permissions", icon: CalendarClock },
  { to: "/admin/reports", label: "Attendance Reports", icon: BarChart3 },
];

function getInitials(name) {
  if (!name || typeof name !== "string") return "AD";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function AdminLayout({
  title = "Admin Console",
  subtitle = "Calibo AI Academy",
  children,
}) {
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useSidebarDrawer();
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileRef = useRef(null);

  const adminUser = getAdminUser();
  const displayName = adminUser?.name || adminUser?.full_name || "Administrator";
  const displayEmail = adminUser?.email || "admin@calibo.ai";
  const initials = getInitials(displayName);

  useEffect(() => {
    function handleOutsideClick(event) {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setProfileMenuOpen(false);
      }
    }
    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setProfileMenuOpen(false);
        setSidebarOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [setSidebarOpen]);

  function handleLogout() {
    clearAdminSession();
    setProfileMenuOpen(false);
    setSidebarOpen(false);
    navigate("/", { replace: true });
  }

  return (
    <div className="trainer-layout">
      {sidebarOpen && (
        <div
          className="trainer-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`trainer-sidebar ${sidebarOpen ? "is-open" : ""}`}
        aria-label="Admin navigation"
      >
        <div className="sidebar-brand-row">
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              <GraduationCap size={20} />
            </div>
            <div>
              <span className="brand-name">Calibo</span>
              <span className="brand-product">AttendEase</span>
            </div>
          </div>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-section-label">ADMIN WORKSPACE</div>

        <nav className="sidebar-nav">
          {ADMIN_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `sidebar-link ${isActive ? "active" : ""}`
                }
              >
                <Icon size={18} className="sidebar-link-icon" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <button
            type="button"
            className="sidebar-logout-btn"
            onClick={handleLogout}
          >
            <LogOut size={18} />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      <div className="trainer-content-shell">
        <header className="trainer-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={sidebarOpen}
            >
              <Menu size={20} />
            </button>

            <div className="topbar-logo-compact">
              <div className="brand-mark small" aria-hidden="true">
                <GraduationCap size={16} />
              </div>
              <span>Calibo AttendEase</span>
            </div>

            <div className="topbar-title-group">
              <h1 className="topbar-title">{title}</h1>
              <span className="topbar-subtitle">{subtitle}</span>
            </div>
          </div>

          <div className="topbar-right">
            <div className="topbar-popover-anchor" ref={profileRef}>
              <button
                type="button"
                className="profile-trigger"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
              >
                <div className="profile-avatar" aria-hidden="true">
                  {initials}
                </div>
                <div className="profile-meta">
                  <span className="profile-name">{displayName}</span>
                  <span className="profile-role">ADMIN</span>
                </div>
                <ChevronDown size={16} className="profile-chevron" />
              </button>

              {profileMenuOpen && (
                <div className="topbar-dropdown profile-dropdown" role="menu">
                  <div className="profile-dropdown-head">
                    <div className="profile-avatar large" aria-hidden="true">
                      {initials}
                    </div>
                    <div className="profile-dropdown-info">
                      <strong>{displayName}</strong>
                      <span>{displayEmail}</span>
                      <span className="role-chip">
                        <ShieldCheck size={12} />
                        ADMIN
                      </span>
                    </div>
                  </div>

                  <div className="dropdown-divider" />

                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      navigate("/admin");
                    }}
                    role="menuitem"
                  >
                    <LayoutDashboard size={15} />
                    <span>Admin Overview</span>
                  </button>
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      navigate("/admin/leaves");
                    }}
                    role="menuitem"
                  >
                    <CalendarClock size={15} />
                    <span>Leave &amp; Permissions</span>
                  </button>

                  <div className="dropdown-divider" />

                  <button
                    type="button"
                    className="dropdown-item danger"
                    onClick={handleLogout}
                    role="menuitem"
                  >
                    <LogOut size={15} />
                    <span>Logout</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="trainer-main">{children}</main>
      </div>
    </div>
  );
}

export default AdminLayout;
