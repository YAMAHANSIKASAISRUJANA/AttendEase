import React, { useEffect, useRef, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Layers,
  ClipboardCheck,
  History,
  FileEdit,
  CalendarClock,
  LogOut,
  Bell,
  ChevronDown,
  Menu,
  X,
  GraduationCap,
  User,
  ShieldCheck,
} from "lucide-react";
import { clearAuthSession, getStoredUser } from "./services/trainerApi";
import { useSidebarDrawer } from "../hooks/useSidebarDrawer";
import "./trainer.css";

const NAV_ITEMS = [
  { to: "/trainer", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/trainer/batches", label: "Assigned Batches", icon: Layers },
  { to: "/trainer/attendance", label: "Mark Attendance", icon: ClipboardCheck },
  { to: "/trainer/history", label: "Attendance History", icon: History },
  { to: "/trainer/correction", label: "Attendance Corrections", icon: FileEdit },
  { to: "/trainer/leaves", label: "Leave Requests", icon: CalendarClock },
];

function getInitials(name) {
  if (!name || typeof name !== "string") return "TR";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function TrainerLayout({
  title = "Trainer Dashboard",
  subtitle = "Calibo AI Academy",
  trainerProfile = null,
  notifications = [],
  children,
}) {
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useSidebarDrawer();
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const profileRef = useRef(null);
  const notifRef = useRef(null);

  const storedUser = getStoredUser();
  const displayName =
    trainerProfile?.name || storedUser?.name || storedUser?.full_name || "Trainer";
  const displayEmail =
    trainerProfile?.email || storedUser?.email || "Trainer Account";
  const displayRole = trainerProfile?.role || storedUser?.role || "Trainer";
  const initials = getInitials(displayName);

  useEffect(() => {
    function handleOutsideClick(event) {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setProfileMenuOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setNotificationsOpen(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setProfileMenuOpen(false);
        setNotificationsOpen(false);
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
    clearAuthSession();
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
        aria-label="Trainer navigation"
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

        <div className="sidebar-section-label">TRAINER WORKSPACE</div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map((item) => {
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
            <div className="topbar-popover-anchor" ref={notifRef}>
              <button
                type="button"
                className="icon-action-btn"
                onClick={() => {
                  setNotificationsOpen((prev) => !prev);
                  setProfileMenuOpen(false);
                }}
                aria-label="View notifications"
                aria-expanded={notificationsOpen}
              >
                <Bell size={19} />
                {notifications.length > 0 && (
                  <span className="notif-badge">{notifications.length}</span>
                )}
              </button>

              {notificationsOpen && (
                <div className="topbar-dropdown notif-dropdown" role="menu">
                  <div className="dropdown-header">
                    <strong>Notifications</strong>
                    <span className="badge-pill badge-lavender">
                      {notifications.length}
                    </span>
                  </div>
                  {notifications.length === 0 ? (
                    <div className="dropdown-empty">
                      No new notifications for your assigned batches.
                    </div>
                  ) : (
                    <ul className="notif-list">
                      {notifications.map((note, idx) => (
                        <li key={note.id || idx} className="notif-item">
                          <span className="notif-title">{note.title}</span>
                          <span className="notif-meta">{note.meta}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <div className="topbar-popover-anchor" ref={profileRef}>
              <button
                type="button"
                className="profile-trigger"
                onClick={() => {
                  setProfileMenuOpen((prev) => !prev);
                  setNotificationsOpen(false);
                }}
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
              >
                <div className="profile-avatar" aria-hidden="true">
                  {initials}
                </div>
                <div className="profile-meta">
                  <span className="profile-name">{displayName}</span>
                  <span className="profile-role">{displayRole}</span>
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
                        {displayRole}
                      </span>
                    </div>
                  </div>

                  <div className="dropdown-divider" />

                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      navigate("/trainer");
                    }}
                    role="menuitem"
                  >
                    <User size={15} />
                    <span>Dashboard Overview</span>
                  </button>
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      navigate("/trainer/batches");
                    }}
                    role="menuitem"
                  >
                    <Layers size={15} />
                    <span>My Assigned Batches</span>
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

export default TrainerLayout;
