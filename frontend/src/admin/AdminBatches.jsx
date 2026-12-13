import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  CheckCircle2,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Search,
  X,
} from "lucide-react";
import AdminLayout from "./AdminLayout";
import {
  clearAdminSession,
  createAdminBatch,
  fetchAdminBatches,
  fetchAdminPhases,
  fetchAdminTrainers,
  toggleAdminBatchStatus,
  updateAdminBatch,
} from "./services/adminApi";

const EMPTY_FORM = {
  batch_id: null,
  phase_id: "",
  batch_code: "",
  batch_name: "",
  course_name: "",
  start_date: "",
  end_date: "",
  trainer_ids: [],
};

function AdminBatches() {
  const navigate = useNavigate();
  const [batches, setBatches] = useState([]);
  const [phases, setPhases] = useState([]);
  const [trainers, setTrainers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState("");

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [phaseFilter, setPhaseFilter] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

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
    if (phaseFilter) params.phase_id = phaseFilter;

    Promise.all([
      fetchAdminBatches(params),
      fetchAdminPhases(),
      fetchAdminTrainers({ status: "all" }),
    ])
      .then(([batchRes, phaseRes, trainerRes]) => {
        if (!isMounted) return;
        setBatches(Array.isArray(batchRes?.batches) ? batchRes.batches : []);
        setPhases(Array.isArray(phaseRes?.phases) ? phaseRes.phases : []);
        setTrainers(
          Array.isArray(trainerRes?.trainers) ? trainerRes.trainers : []
        );
        setApiError("");
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err?.status === 401 || err?.status === 403) {
          clearAdminSession();
          navigate("/admin/login", { replace: true });
          return;
        }
        setApiError(err?.message || "Failed to load batches.");
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [debouncedSearch, navigate, phaseFilter, reloadTick, statusFilter]);

  function loadData() {
    setLoading(true);
    setReloadTick((t) => t + 1);
  }

  function openCreateModal() {
    setFormError("");
    setBannerSuccess("");
    setBannerError("");
    setForm({
      ...EMPTY_FORM,
      phase_id: phases[0]?.phase_id ? String(phases[0].phase_id) : "",
    });
    setModalOpen(true);
  }

  function openEditModal(batch) {
    setFormError("");
    setBannerSuccess("");
    setBannerError("");
    setForm({
      batch_id: batch.batch_id,
      phase_id: String(batch.phase_id || ""),
      batch_code: batch.batch_code || "",
      batch_name: batch.batch_name || "",
      course_name: batch.course_name || "",
      start_date: batch.start_date || "",
      end_date: batch.end_date || "",
      trainer_ids: Array.isArray(batch.trainer_ids) ? batch.trainer_ids : [],
    });
    setModalOpen(true);
  }

  function toggleTrainerSelection(trainerId) {
    setForm((prev) => ({
      ...prev,
      trainer_ids: prev.trainer_ids.includes(trainerId)
        ? prev.trainer_ids.filter((id) => id !== trainerId)
        : [...prev.trainer_ids, trainerId],
    }));
  }

  async function handleSaveBatch(e) {
    e.preventDefault();
    setFormError("");
    if (!form.phase_id) {
      setFormError("Please select a phase.");
      return;
    }
    if (!form.batch_name.trim()) {
      setFormError("Batch name is required.");
      return;
    }
    if (form.start_date && form.end_date && form.end_date < form.start_date) {
      setFormError("End date cannot be earlier than start date.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        phase_id: Number(form.phase_id),
        batch_name: form.batch_name.trim(),
        batch_code: form.batch_code.trim() || undefined,
        course_name: form.course_name.trim() || undefined,
        start_date: form.start_date || undefined,
        end_date: form.end_date || undefined,
        trainer_ids: form.trainer_ids,
      };
      const res = form.batch_id
        ? await updateAdminBatch(form.batch_id, payload)
        : await createAdminBatch(payload);
      setModalOpen(false);
      setBannerSuccess(res?.message || "Batch saved successfully.");
      await loadData();
    } catch (err) {
      setFormError(err?.message || "Failed to save batch.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus(batch) {
    setBannerError("");
    setBannerSuccess("");
    try {
      const res = await toggleAdminBatchStatus(batch.batch_id, !batch.is_active);
      setBannerSuccess(
        res?.message ||
          `Batch ${batch.batch_name} ${batch.is_active ? "deactivated" : "activated"}.`
      );
      await loadData();
    } catch (err) {
      setBannerError(err?.message || "Failed to update batch status.");
    }
  }

  const activeCount = batches.filter((b) => b.is_active).length;

  return (
    <AdminLayout
      title="Batch Management"
      subtitle="Create batches, assign trainers, and manage batch status"
    >
      <section className="page-intro-card">
        <div>
          <span className="page-eyebrow">Academy Structure</span>
          <h2>Batches &amp; Trainer Assignments</h2>
          <p>
            Configure training batches across phases, track active learners,
            and manage trainer batch access.
          </p>
        </div>
        <div className="intro-summary-chips">
          <div className="intro-stat-chip">
            <Layers size={16} />
            <div>
              <strong>{batches.length}</strong>
              <span>Shown Batches</span>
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
            <span>Add Batch</span>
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
              placeholder="Search batch code, name, course, or phase..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <select
            aria-label="Filter by phase"
            className="filter-select"
            value={phaseFilter}
            onChange={(e) => setPhaseFilter(e.target.value)}
          >
            <option value="">All Phases</option>
            {phases.map((p) => (
              <option key={p.phase_id} value={p.phase_id}>
                {p.phase_name}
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
            <span>Loading batches...</span>
          </div>
        ) : batches.length === 0 ? (
          <div className="empty-state">
            <Layers size={26} />
            <h4>No batches found</h4>
            <p>Adjust your filters or add a new training batch.</p>
          </div>
        ) : (
          <>
            <div className="table-wrap desktop-only-table">
              <table className="trainer-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Phase &amp; Batch</th>
                    <th>Course</th>
                    <th>Duration</th>
                    <th>Assigned Trainers</th>
                    <th>Learners</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.batch_id}>
                      <td>
                        <span className="batch-id-chip">{b.batch_code}</span>
                      </td>
                      <td>
                        <div className="cell-primary">{b.batch_name}</div>
                        <span className="cell-secondary">{b.phase_name}</span>
                      </td>
                      <td>{b.course_name || "—"}</td>
                      <td>
                        <span className="cell-secondary">
                          {b.start_date || b.end_date
                            ? `${b.start_date || "TBD"} → ${b.end_date || "TBD"}`
                            : "Ongoing"}
                        </span>
                      </td>
                      <td>
                        {b.trainers?.length ? (
                          b.trainers.map((t) => t.name).join(", ")
                        ) : (
                          <span className="cell-secondary">Unassigned</span>
                        )}
                      </td>
                      <td>
                        <span className="learner-count-chip">
                          {b.learner_count}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`status-pill ${
                            b.is_active ? "status-success" : "status-neutral"
                          }`}
                        >
                          {b.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="text-right">
                        <div className="table-actions">
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            onClick={() => openEditModal(b)}
                          >
                            <Pencil size={13} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-secondary-light"
                            onClick={() => handleToggleStatus(b)}
                          >
                            {b.is_active ? "Deactivate" : "Activate"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-card-list">
              {batches.map((b) => (
                <div className="mobile-data-card" key={b.batch_id}>
                  <div className="mobile-card-top">
                    <div>
                      <strong>
                        {b.phase_name} — {b.batch_name}
                      </strong>
                      <span className="cell-secondary">{b.batch_code}</span>
                    </div>
                    <span
                      className={`status-pill ${
                        b.is_active ? "status-success" : "status-neutral"
                      }`}
                    >
                      {b.is_active ? "Active" : "Inactive"}
                    </span>
                  </div>
                  <div className="history-mobile-meta">
                    <span>Course: {b.course_name || "—"}</span>
                    <span>Learners: {b.learner_count}</span>
                    <span>
                      Trainers:{" "}
                      {b.trainers?.length
                        ? b.trainers.map((t) => t.name).join(", ")
                        : "Unassigned"}
                    </span>
                  </div>
                  <div className="mobile-card-actions">
                    <button
                      type="button"
                      className="btn btn-xs btn-outline"
                      onClick={() => openEditModal(b)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-secondary-light"
                      onClick={() => handleToggleStatus(b)}
                    >
                      {b.is_active ? "Deactivate" : "Activate"}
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
                <h3>{form.batch_id ? "Edit Batch" : "Add New Batch"}</h3>
                <p>Configure phase, dates, and assigned trainers.</p>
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

            <form onSubmit={handleSaveBatch} className="admin-form-stack">
              <div className="admin-form-grid">
                <div className="control-field">
                  <label htmlFor="batch-phase">Phase</label>
                  <select
                    id="batch-phase"
                    className="filter-select"
                    value={form.phase_id}
                    onChange={(e) =>
                      setForm({ ...form, phase_id: e.target.value })
                    }
                  >
                    <option value="">Select Phase</option>
                    {phases.map((p) => (
                      <option key={p.phase_id} value={p.phase_id}>
                        {p.phase_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="control-field">
                  <label htmlFor="batch-code">Batch Code</label>
                  <input
                    id="batch-code"
                    type="text"
                    className="search-input"
                    placeholder="e.g. AI-2026-P1B1"
                    value={form.batch_code}
                    onChange={(e) =>
                      setForm({ ...form, batch_code: e.target.value })
                    }
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="batch-name">Batch Name *</label>
                  <input
                    id="batch-name"
                    type="text"
                    className="search-input"
                    placeholder="e.g. Batch 1"
                    value={form.batch_name}
                    onChange={(e) =>
                      setForm({ ...form, batch_name: e.target.value })
                    }
                    required
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="batch-course">Course Name</label>
                  <input
                    id="batch-course"
                    type="text"
                    className="search-input"
                    placeholder="e.g. Applied Generative AI"
                    value={form.course_name}
                    onChange={(e) =>
                      setForm({ ...form, course_name: e.target.value })
                    }
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="batch-start">Start Date</label>
                  <input
                    id="batch-start"
                    type="date"
                    className="date-input"
                    value={form.start_date}
                    onChange={(e) =>
                      setForm({ ...form, start_date: e.target.value })
                    }
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="batch-end">End Date</label>
                  <input
                    id="batch-end"
                    type="date"
                    className="date-input"
                    value={form.end_date}
                    onChange={(e) =>
                      setForm({ ...form, end_date: e.target.value })
                    }
                  />
                </div>
              </div>

              <fieldset className="admin-checkbox-fieldset">
                <legend>Assign Trainers</legend>
                <div className="admin-checkbox-grid">
                  {trainers
                    .filter(
                      (t) =>
                        t.is_active || form.trainer_ids.includes(t.trainer_id)
                    )
                    .map((t) => (
                      <label
                        key={t.trainer_id}
                        className="admin-checkbox-option"
                      >
                        <input
                          type="checkbox"
                          checked={form.trainer_ids.includes(t.trainer_id)}
                          onChange={() => toggleTrainerSelection(t.trainer_id)}
                        />
                        <span>{t.name}</span>
                      </label>
                    ))}
                </div>
              </fieldset>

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
                  {saving ? "Saving..." : "Save Batch"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}

export default AdminBatches;
