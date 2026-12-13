import React from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  GraduationCap,
  Layers,
  Lock,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import "./trainer/trainer.css";
import "./welcome.css";

const PORTAL_CARDS = [
  {
    key: "ADMIN",
    title: "Admin Portal",
    description:
      "Manage users, trainers, learners and academy operations.",
    cta: "Continue as Admin",
    icon: ShieldCheck,
    to: "/admin/login",
  },
  {
    key: "TRAINER",
    title: "Trainer Portal",
    description:
      "Manage assigned batches, mark attendance and monitor learner progress.",
    cta: "Continue as Trainer",
    icon: Users,
    to: "/trainer/login",
  },
  {
    key: "LEARNER",
    title: "Learner Portal",
    description:
      "View attendance records, leave applications and personal learning information.",
    cta: "Continue as Learner",
    icon: GraduationCap,
    to: "/learner/login",
  },
];

const PLATFORM_FEATURES = [
  {
    title: "Smart Attendance Tracking",
    description: "Record and monitor daily attendance.",
    icon: CalendarCheck,
  },
  {
    title: "Batch Management",
    description: "Organize trainers and learners by assigned batches.",
    icon: Layers,
  },
  {
    title: "Leave Management",
    description: "Manage leave applications and official leave records.",
    icon: CalendarClock,
  },
  {
    title: "Analytics and Reports",
    description: "Monitor attendance trends and performance.",
    icon: BarChart3,
  },
];

function WelcomePage() {
  const navigate = useNavigate();

  return (
    <div className="welcome-page">
      {/* Lightweight animated lavender-violet background */}
      <div className="ae-bg-canvas" aria-hidden="true">
        <div className="ae-blob ae-blob-1" />
        <div className="ae-blob ae-blob-2" />
        <div className="ae-blob ae-blob-3" />
        <div className="ae-float-ring ae-ring-1" />
        <div className="ae-float-ring ae-ring-2" />
        <div className="ae-float-ring ae-ring-3" />
        <div className="ae-light-sweep" />
      </div>

      <div className="ae-container">
        {/* Top Glass Navbar */}
        <header className="ae-navbar">
          <div className="ae-brand">
            <div className="ae-brand-mark" aria-hidden="true">
              <GraduationCap size={22} />
            </div>
            <div>
              <span className="ae-brand-org">Calibo AI Academy</span>
              <h1 className="ae-brand-name">AttendEase</h1>
            </div>
          </div>

          <nav className="ae-nav-actions" aria-label="Welcome navigation">
            <a href="#portals" className="ae-nav-link">
              Portals
            </a>
            <a href="#features" className="ae-nav-link">
              Features
            </a>
            <span className="ae-nav-pill">
              <Lock size={13} />
              <span>Role-Based Access</span>
            </span>
          </nav>
        </header>

        {/* Hero Section */}
        <section className="ae-hero" aria-labelledby="hero-heading">
          <div className="ae-hero-copy">
            <span className="ae-welcome-pill">
              <Sparkles size={14} />
              <span>Welcome to AttendEase</span>
            </span>

            <h2 id="hero-heading" className="ae-hero-title">
              Smart Attendance.{" "}
              <span className="ae-hero-title-accent">Simple Management.</span>
            </h2>

            <p className="ae-hero-subtitle">
              One platform to manage attendance, trainers, learners and leave
              records efficiently.
            </p>

            <p className="ae-hero-supporting">
              Your unified academy attendance management platform.
            </p>

            <div className="ae-hero-actions">
              <a href="#portals" className="ae-btn-primary">
                <span>Choose Your Portal</span>
                <ArrowRight size={16} />
              </a>
              <a href="#features" className="ae-btn-secondary">
                <span>Explore Features</span>
              </a>
            </div>
          </div>

          {/* Education & Tech Illustration */}
          <div className="ae-hero-visual" aria-hidden="true">
            <div className="ae-illus-card">
              <div className="ae-floating-chip ae-chip-top">
                <CheckCircle2 size={15} color="#10b981" />
                <span>Real-Time Attendance</span>
              </div>

              <div className="ae-illus-header">
                <div className="ae-illus-title-wrap">
                  <div className="ae-illus-emblem">
                    <GraduationCap size={19} />
                  </div>
                  <div>
                    <span className="ae-illus-label">
                      Calibo Academy Hub
                    </span>
                    <span className="ae-illus-sub">
                      Attendance &amp; Leave Overview
                    </span>
                  </div>
                </div>
                <span className="ae-illus-status-pill">Active</span>
              </div>

              <div className="ae-illus-svg-stage">
                <div className="ae-illus-bars">
                  <div className="ae-illus-bar b1" />
                  <div className="ae-illus-bar b2" />
                  <div className="ae-illus-bar b3" />
                  <div className="ae-illus-bar b4" />
                  <div className="ae-illus-bar b5" />
                </div>

                <div className="ae-illus-metrics">
                  <div className="ae-illus-metric">
                    <strong>Admin</strong>
                    <span>Operations</span>
                  </div>
                  <div className="ae-illus-metric">
                    <strong>Trainer</strong>
                    <span>Batches</span>
                  </div>
                  <div className="ae-illus-metric">
                    <strong>Learner</strong>
                    <span>Leaves</span>
                  </div>
                </div>
              </div>

              <div className="ae-floating-chip ae-chip-bottom">
                <ShieldCheck size={15} color="#6d28d9" />
                <span>JWT Secured</span>
              </div>
            </div>
          </div>
        </section>

        {/* Role Selection Section */}
        <section
          id="portals"
          className="ae-section"
          aria-labelledby="portals-heading"
        >
          <div className="ae-section-head">
            <span className="ae-section-eyebrow">Workspace Access</span>
            <h2 id="portals-heading" className="ae-section-title">
              Choose Your Portal
            </h2>
            <p className="ae-section-subtitle">
              Select your role to access your workspace.
            </p>
          </div>

          <div className="ae-roles-grid">
            {PORTAL_CARDS.map((card, index) => {
              const Icon = card.icon;
              return (
                <article
                  key={card.key}
                  className="ae-role-card"
                  style={{ "--stagger": index }}
                  onClick={() => navigate(card.to)}
                >
                  <div className="ae-role-top">
                    <div className="ae-role-icon-box" aria-hidden="true">
                      <Icon size={26} />
                    </div>
                    <h3 className="ae-role-title">{card.title}</h3>
                    <p className="ae-role-desc">{card.description}</p>
                  </div>

                  <button
                    type="button"
                    className="ae-role-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(card.to);
                    }}
                  >
                    <span>{card.cta}</span>
                    <ArrowRight size={16} className="ae-btn-arrow" />
                  </button>
                </article>
              );
            })}
          </div>
        </section>

        {/* Features Section */}
        <section
          id="features"
          className="ae-section"
          aria-labelledby="features-heading"
        >
          <div className="ae-section-head">
            <span className="ae-section-eyebrow">Platform Capabilities</span>
            <h2 id="features-heading" className="ae-section-title">
              Everything You Need in One Place
            </h2>
            <p className="ae-section-subtitle">
              Built for Calibo AI Academy workflows across administration,
              training, and leave tracking.
            </p>
          </div>

          <div className="ae-features-grid">
            {PLATFORM_FEATURES.map((feat, index) => {
              const Icon = feat.icon;
              return (
                <article
                  key={feat.title}
                  className="ae-feature-card"
                  style={{ "--stagger": index }}
                >
                  <div className="ae-feature-icon" aria-hidden="true">
                    <Icon size={21} />
                  </div>
                  <h3 className="ae-feature-title">{feat.title}</h3>
                  <p className="ae-feature-desc">{feat.description}</p>
                </article>
              );
            })}
          </div>
        </section>
      </div>

      {/* Clean Footer */}
      <footer className="ae-footer">
        <div className="ae-footer-inner">
          <div className="ae-footer-brand">
            <strong>AttendEase</strong>
            <span>Making academy management simpler and smarter.</span>
          </div>
          <p className="ae-footer-copy">
            &copy; 2026 AttendEase. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}

export default WelcomePage;
