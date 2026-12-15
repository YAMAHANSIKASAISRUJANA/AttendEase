import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Users,
  X,
} from "lucide-react";
import AdminLayout from "./AdminLayout";
import {
  clearAdminSession,
  createAdminLearner,
  fetchAdminBatches,
  fetchAdminLearners,
  toggleAdminLearnerStatus,
  transferAdminLearner,
  updateAdminLearner,
} from "./services/adminApi";

const EMPTY_FORM = {
  learner_id: null,
  reg_no: "",
  name: "",
  email: "",
  phone: "",
  batch_id: "",
  parent_name: "",
  parent_phone: "",
  branch: "",
  academic_year: "",
  college: "",
  password: "",
};

function AdminLearners() {
  const navigate = useNavigate();
  const [learners, setLearners] = useState([]);
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState("");

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const [transferTarget, setTransferTarget] = useState(null);
  const [transferBatchId, setTransferBatchId] = useState("");
  const [transferError, setTransferError] = useState("");
  const [transferring, setTransferring] = useState(false);

  const [bannerSuccess, setBannerSuccess] = useState("");
  const [bannerError, setBannerError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    let isMounted = true;
    const params = { status: statusFilter };
    if (debouncedSearch) params.q = debouncedSearch;
    if (batchFilter) params.batch_id = batchFilter;

    Promise.all([
      fetchAdminLearners(params),
      fetchAdminBatches({ status: "all" }),
    ])
      .then(([learnerRes, batchRes]) => {
        if (!isMounted) return;
        setLearners(
          Array.isArray(learnerRes?.learners) ? learnerRes.learners : []
        );
        setBatches(Array.isArray(batchRes?.batches) ? batchRes.batches : []);
        setApiError("");
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err?.status === 401 || err?.status === 403) {
          clearAdminSession();
          navigate("/admin/login", { replace: true });
          return;
        }
        setApiError(err?.message || "Failed to load learners.");
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [batchFilter, debouncedSearch, navigate, reloadTick, statusFilter]);

  function loadData() {
    setLoading(true);
    setReloadTick((t) => t + 1);
  }

  const activeBatches = batches.filter((b) => b.is_active);

  function openCreateModal() {
    setFormError("");
    setBannerSuccess("");
    setBannerError("");
    setForm({
      ...EMPTY_FORM,
      batch_id: activeBatches[0]?.batch_id
        ? String(activeBatches[0].batch_id)
        : "",
    });
    setModalOpen(true);
  }

  function openEditModal(learner) {
    setFormError("");
    setBannerSuccess("");
    setBannerError("");
    setForm({
      learner_id: learner.learner_id,
      reg_no: learner.reg_no || "",
      name: learner.name || "",
      email: learner.email || "",
      phone: learner.phone || "",
      batch_id: learner.batch_id ? String(learner.batch_id) : "",
      parent_name: learner.parent_name || "",
      parent_phone: learner.parent_phone || "",
      branch: learner.branch || "",
      academic_year: learner.academic_year || "",
      college: learner.college || "",
      password: "",
    });
    setModalOpen(true);
  }

  function openTransferModal(learner) {
    setTransferError("");
    setBannerSuccess("");
    setBannerError("");
    const alternative = activeBatches.find(
      (b) => b.batch_id !== learner.batch_id
    );
    setTransferTarget(learner);
    setTransferBatchId(
      alternative ? String(alternative.batch_id) : String(learner.batch_id || "")
    );
  }

  async function handleSaveLearner(e) {
    e.preventDefault();
    setFormError("");
    if (!form.name.trim() || !form.email.trim()) {
      setFormError("Full name and email are required.");
      return;
    }
    if (!form.batch_id) {
      setFormError("Please select an active batch.");
      return;
    }
    if (
      form.password.trim() &&
      form.password.length < 8
    ) {
      setFormError("Password must be at least 8 characters.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        reg_no: form.reg_no.trim() || undefined,
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim() || undefined,
        batch_id: Number(form.batch_id),
        parent_name: form.parent_name.trim() || undefined,
        parent_phone: form.parent_phone.trim() || undefined,
        branch: form.branch.trim() || undefined,
        academic_year: form.academic_year.trim() || undefined,
        college: form.college.trim() || undefined,
      };
      if (form.password.trim()) {
        payload.password = form.password;
      }

      const res = form.learner_id
        ? await updateAdminLearner(form.learner_id, payload)
        : await createAdminLearner(payload);

      setModalOpen(false);
      setBannerSuccess(res?.message || "Learner saved successfully.");
      await loadData();
    } catch (err) {
      setFormError(err?.message || "Failed to save learner.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmTransfer(e) {
    e.preventDefault();
    if (!transferTarget) return;
    setTransferError("");
    if (!transferBatchId) {
      setTransferError("Select a target batch.");
      return;
    }
    setTransferring(true);
    try {
      const res = await transferAdminLearner(
        transferTarget.learner_id,
        Number(transferBatchId)
      );
      setTransferTarget(null);
      setBannerSuccess(res?.message || "Learner transferred successfully.");
      await loadData();
    } catch (err) {
      setTransferError(err?.message || "Failed to transfer learner.");
    } finally {
      setTransferring(false);
    }
  }

  async function handleToggleStatus(learner) {
    setBannerError("");
    setBannerSuccess("");
    try {
      const res = await toggleAdminLearnerStatus(
        learner.learner_id,
        !learner.is_active
      );
      setBannerSuccess(
        res?.message ||
          `Learner ${learner.name} ${learner.is_active ? "deactivated" : "activated"}.`
      );
      await loadData();
    } catch (err) {
      setBannerError(err?.message || "Failed to update learner status.");
    }
  }

  const activeCount = learners.filter((l) => l.is_active).length;

  return (
    <AdminLayout
      title="Learner Management"
      subtitle="Register learners, manage profiles, and handle batch transfers"
    >
      <section className="page-intro-card">
        <div>
          <span className="page-eyebrow">Student Directory</span>
          <h2>Learners &amp; Enrollments</h2>
          <p>
            Register learners into active batches, update contact details, or
            transfer learners safely without losing attendance history.
          </p>
        </div>
        <div className="intro-summary-chips">
          <div className="intro-stat-chip">
            <Users size={16} />
            <div>
              <strong>{learners.length}</strong>
              <span>Matching Learners</span>
            </div>
          </div>
          <div className="intro-stat-chip">
            <CheckCircle2 size={16} />
            <div>
              <strong>{activeCount}</strong>
              <span>Active</span>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={openCreateModal}
          >
            <Plus size={16} />
            <span>Register Learner</span>
          </button>
        </div>
      </section>

      {bannerSuccess && (
        <div className="status-banner success" role="status">
          <div className="status-banner-content">
            <CheckCircle2 size={18} />
            <div>
              <strong>Updated</strong>
              <p>{bannerSuccess}</p>
            </div>
          </div>
        </div>
      )}

      {(bannerError || apiError) && (
        <div className="status-banner error" role="alert">
          <div className="status-banner-content">
            <AlertCircle size={18} />
            <div>
              <strong>Error</strong>
              <p>{bannerError || apiError}</p>
            </div>
          </div>
        </div>
      )}

      <section className="panel-card toolbar-card">
        <div className="filter-toolbar">
          <div className="search-input-wrap">
            <Search size={15} className="search-input-icon" />
            <input
              type="text"
              className="search-input"
              placeholder="Search learner name, reg no, or email..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <select
            aria-label="Filter by batch"
            className="filter-select"
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
          >
            <option value="">All Batches</option>
            {batches.map((b) => (
              <option key={b.batch_id} value={b.batch_id}>
                {b.phase_name} — {b.batch_name}
              </option>
            ))}
          </select>

          <div className="filter-pills-group">
            {["all", "active", "inactive"].map((s) => (
              <button
                key={s}
                type="button"
                className={`filter-pill ${statusFilter === s ? "active" : ""}`}
                onClick={() => setStatusFilter(s)}
              >
                {s === "all" ? "All" : s === "active" ? "Active" : "Inactive"}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="panel-card">
        {loading ? (
          <div className="panel-loading">
            <Loader2 size={20} className="spin-icon" />
            <span>Loading learners...</span>
          </div>
        ) : learners.length === 0 ? (
          <div className="empty-state">
            <Users size={26} />
            <h4>No learners found</h4>
            <p>Adjust your filters or register a new learner.</p>
          </div>
        ) : (
          <>
            <div className="table-wrap desktop-only-table">
              <table className="trainer-table">
                <thead>
                  <tr>
                    <th>Reg. No</th>
                    <th>Learner</th>
                    <th>Phone</th>
                    <th>Phase &amp; Batch</th>
                    <th>Branch</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {learners.map((l) => (
                    <tr key={l.learner_id}>
                      <td>
                        <span className="batch-id-chip">{l.reg_no}</span>
                      </td>
                      <td>
                        <div className="cell-primary">{l.name}</div>
                        <span className="cell-secondary">{l.email}</span>
                      </td>
                      <td>{l.phone || "—"}</td>
                      <td>
                        {l.batch_name ? (
                          <div>
                            <div className="cell-primary">{l.batch_name}</div>
                            <span className="cell-secondary">
                              {l.phase_name}
                            </span>
                          </div>
                        ) : (
                          <span className="cell-secondary">Unassigned</span>
                        )}
                      </td>
                      <td>{l.branch || "—"}</td>
                      <td>
                        <span
                          className={`status-pill ${
                            l.is_active ? "status-success" : "status-neutral"
                          }`}
                        >
                          {l.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="text-right">
                        <div className="table-actions">
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            onClick={() => openEditModal(l)}
                          >
                            <Pencil size={13} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            onClick={() => openTransferModal(l)}
                          >
                            <ArrowRightLeft size={13} />
                            <span>Transfer</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-secondary-light"
                            onClick={() => handleToggleStatus(l)}
                          >
                            {l.is_active ? "Deactivate" : "Activate"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-card-list">
              {learners.map((l) => (
                <div className="mobile-data-card" key={l.learner_id}>
                  <div className="mobile-card-top">
                    <div>
                      <strong>{l.name}</strong>
                      <span className="cell-secondary">
                        {l.reg_no} · {l.email}
                      </span>
                    </div>
                    <span
                      className={`status-pill ${
                        l.is_active ? "status-success" : "status-neutral"
                      }`}
                    >
                      {l.is_active ? "Active" : "Inactive"}
                    </span>
                  </div>
                  <div className="history-mobile-meta">
                    <span>
                      Batch:{" "}
                      {l.batch_name
                        ? `${l.phase_name} — ${l.batch_name}`
                        : "Unassigned"}
                    </span>
                    <span>Phone: {l.phone || "—"}</span>
                  </div>
                  <div className="mobile-card-actions">
                    <button
                      type="button"
                      className="btn btn-xs btn-outline"
                      onClick={() => openEditModal(l)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-outline"
                      onClick={() => openTransferModal(l)}
                    >
                      Transfer
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-secondary-light"
                      onClick={() => handleToggleStatus(l)}
                    >
                      {l.is_active ? "Deactivate" : "Activate"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {modalOpen && (
        <div
          className="trainer-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => !saving && setModalOpen(false)}
        >
          <div
            className="trainer-modal admin-modal-wide"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="trainer-modal-head">
              <div>
                <h3>
                  {form.learner_id ? "Edit Learner" : "Register Learner"}
                </h3>
                <p>Manage student enrollment and academic profile details.</p>
              </div>
              <button
                type="button"
                className="icon-action-btn"
                onClick={() => setModalOpen(false)}
                disabled={saving}
              >
                <X size={18} />
              </button>
            </div>

            {formError && (
              <div className="auth-error-alert" role="alert">
                <AlertCircle size={16} />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveLearner} className="admin-form-stack">
              <div className="admin-form-grid">
                <div className="control-field">
                  <label htmlFor="lr-reg">Registration No</label>
                  <input
                    id="lr-reg"
                    type="text"
                    className="search-input"
                    placeholder="e.g. 22U41A0501"
                    value={form.reg_no}
                    onChange={(e) =>
                      setForm({ ...form, reg_no: e.target.value })
                    }
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="lr-name">Full Name *</label>
                  <input
                    id="lr-name"
                    type="text"
                    className="search-input"
                    placeholder="Learner full name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    required
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="lr-email">Email *</label>
                  <input
                    id="lr-email"
                    type="email"
                    className="search-input"
                    placeholder="learner@example.com"
                    value={form.email}
                    onChange={(e) =>
                      setForm({ ...form, email: e.target.value })
                    }
                    required
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="lr-phone">Phone</label>
                  <input
                    id="lr-phone"
                    type="text"
                    className="search-input"
                    placeholder="10-digit phone number"
                    value={form.phone}
                    onChange={(e) =>
                      setForm({ ...form, phone: e.target.value })
                    }
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="lr-batch">Active Batch *</label>
                  <select
                    id="lr-batch"
                    className="filter-select"
                    value={form.batch_id}
                    onChange={(e) =>
                      setForm({ ...form, batch_id: e.target.value })
                    }
                    required
                  >
                    <option value="">Select active batch</option>
                    {activeBatches.map((b) => (
                      <option key={b.batch_id} value={b.batch_id}>
                        {b.phase_name} — {b.batch_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="control-field">
                  <label htmlFor="lr-branch">Branch</label>
                  <input
                    id="lr-branch"
                    type="text"
                    className="search-input"
                    placeholder="e.g. CSE-AI"
                    value={form.branch}
                    onChange={(e) =>
                      setForm({ ...form, branch: e.target.value })
                    }
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="lr-parent">Parent Name</label>
                  <input
                    id="lr-parent"
                    type="text"
                    className="search-input"
                    value={form.parent_name}
                    onChange={(e) =>
                      setForm({ ...form, parent_name: e.target.value })
                    }
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="lr-parent-phone">Parent Phone</label>
                  <input
                    id="lr-parent-phone"
                    type="text"
                    className="search-input"
                    value={form.parent_phone}
                    onChange={(e) =>
                      setForm({ ...form, parent_phone: e.target.value })
                    }
                  />
                </div>
              </div>

              <div className="control-field">
                <label htmlFor="lr-password">
                  {form.learner_id
                    ? "Activate / Reset Login Password (optional, min 8 characters)"
                    : "Initial Password (optional, min 8 characters)"}
                </label>
                <input
                  id="lr-password"
                  type="password"
                  className="search-input"
                  placeholder={
                    form.learner_id
                      ? "Leave blank to keep existing password unchanged"
                      : "Leave blank to generate a secure undisclosed hash"
                  }
                  value={form.password}
                  onChange={(e) =>
                    setForm({ ...form, password: e.target.value })
                  }
                />
              </div>

              <div className="trainer-modal-foot">
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-sm btn-primary"
                  disabled={saving}
                >
                  {saving ? "Saving..." : "Save Learner"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {transferTarget && (
        <div
          className="trainer-modal-overlay"
          role="dialog"
          aria-modal="true"
          onClick={() => !transferring && setTransferTarget(null)}
        >
          <div className="trainer-modal" onClick={(e) => e.stopPropagation()}>
            <div className="trainer-modal-head">
              <div>
                <h3>Transfer {transferTarget.name}</h3>
                <p>
                  Current batch:{" "}
                  {transferTarget.batch_name
                    ? `${transferTarget.phase_name} — ${transferTarget.batch_name}`
                    : "Unassigned"}
                </p>
              </div>
              <button
                type="button"
                className="icon-action-btn"
                onClick={() => setTransferTarget(null)}
                disabled={transferring}
              >
                <X size={18} />
              </button>
            </div>

            {transferError && (
              <div className="auth-error-alert" role="alert">
                <AlertCircle size={16} />
                <span>{transferError}</span>
              </div>
            )}

            <form onSubmit={handleConfirmTransfer} className="admin-form-stack">
              <div className="control-field">
                <label htmlFor="tr-target-batch">Target Active Batch</label>
                <select
                  id="tr-target-batch"
                  className="filter-select"
                  value={transferBatchId}
                  onChange={(e) => setTransferBatchId(e.target.value)}
                >
                  <option value="">Select batch</option>
                  {activeBatches.map((b) => (
                    <option key={b.batch_id} value={b.batch_id}>
                      {b.phase_name} — {b.batch_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="trainer-modal-foot">
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => setTransferTarget(null)}
                  disabled={transferring}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-sm btn-primary"
                  disabled={transferring}
                >
                  {transferring ? "Transferring..." : "Confirm Transfer"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}

export default AdminLearners;
