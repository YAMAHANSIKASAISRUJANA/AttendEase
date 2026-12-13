import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Search,
  UserCog,
  X,
} from "lucide-react";
import AdminLayout from "./AdminLayout";
import {
  clearAdminSession,
  createAdminTrainer,
  fetchAdminBatches,
  fetchAdminTrainers,
  toggleAdminTrainerStatus,
  updateAdminTrainer,
} from "./services/adminApi";

const EMPTY_FORM = {
  trainer_id: null,
  employee_code: "",
  name: "",
  email: "",
  phone: "",
  specialization: "",
  joining_date: "",
  password: "",
  batch_ids: [],
};

function AdminTrainers() {
  const navigate = useNavigate();
  const [trainers, setTrainers] = useState([]);
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState("");

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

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

    Promise.all([
      fetchAdminTrainers(params),
      fetchAdminBatches({ status: "all" }),
    ])
      .then(([trainerRes, batchRes]) => {
        if (!isMounted) return;
        setTrainers(
          Array.isArray(trainerRes?.trainers) ? trainerRes.trainers : []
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
        setApiError(err?.message || "Failed to load trainers.");
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [debouncedSearch, navigate, reloadTick, statusFilter]);

  function loadData() {
    setLoading(true);
    setReloadTick((t) => t + 1);
  }

  function openCreateModal() {
    setFormError("");
    setBannerSuccess("");
    setBannerError("");
    setForm(EMPTY_FORM);
    setModalOpen(true);
  }

  function openEditModal(trainer) {
    setFormError("");
    setBannerSuccess("");
    setBannerError("");
    setForm({
      trainer_id: trainer.trainer_id,
      employee_code: trainer.employee_code || "",
      name: trainer.name || "",
      email: trainer.email || "",
      phone: trainer.phone || "",
      specialization: trainer.specialization || "",
      joining_date: trainer.joining_date || "",
      password: "",
      batch_ids: Array.isArray(trainer.batch_ids) ? trainer.batch_ids : [],
    });
    setModalOpen(true);
  }

  function toggleBatchSelection(batchId) {
    setForm((prev) => ({
      ...prev,
      batch_ids: prev.batch_ids.includes(batchId)
        ? prev.batch_ids.filter((id) => id !== batchId)
        : [...prev.batch_ids, batchId],
    }));
  }

  async function handleSaveTrainer(e) {
    e.preventDefault();
    setFormError("");
    if (!form.name.trim() || !form.email.trim()) {
      setFormError("Full name and email are required.");
      return;
    }
    if (
      !form.trainer_id &&
      form.password.trim() &&
      form.password.length < 8
    ) {
      setFormError("Initial password must be at least 8 characters.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        employee_code: form.employee_code.trim() || undefined,
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim() || undefined,
        specialization: form.specialization.trim() || undefined,
        joining_date: form.joining_date || undefined,
        batch_ids: form.batch_ids,
      };
      if (!form.trainer_id && form.password.trim()) {
        payload.password = form.password;
      }

      const res = form.trainer_id
        ? await updateAdminTrainer(form.trainer_id, payload)
        : await createAdminTrainer(payload);

      setModalOpen(false);
      setBannerSuccess(res?.message || "Trainer saved successfully.");
      await loadData();
    } catch (err) {
      setFormError(err?.message || "Failed to save trainer.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus(trainer) {
    setBannerError("");
    setBannerSuccess("");
    try {
      const res = await toggleAdminTrainerStatus(
        trainer.trainer_id,
        !trainer.is_active
      );
      setBannerSuccess(
        res?.message ||
          `Trainer ${trainer.name} ${trainer.is_active ? "deactivated" : "activated"}.`
      );
      await loadData();
    } catch (err) {
      setBannerError(err?.message || "Failed to update trainer status.");
    }
  }

  const activeCount = trainers.filter((t) => t.is_active).length;

  return (
    <AdminLayout
      title="Trainer Management"
      subtitle="Manage trainer profiles, credentials, and batch access"
    >
      <section className="page-intro-card">
        <div>
          <span className="page-eyebrow">Faculty Directory</span>
          <h2>Trainers &amp; Batch Assignments</h2>
          <p>
            Add trainers, update specializations, and control which batches each
            trainer can access in the Trainer Portal.
          </p>
        </div>
        <div className="intro-summary-chips">
          <div className="intro-stat-chip">
            <UserCog size={16} />
            <div>
              <strong>{trainers.length}</strong>
              <span>Shown Trainers</span>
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
            <span>Add Trainer</span>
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
              placeholder="Search trainer name, email, ID, or specialization..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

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
            <span>Loading trainers...</span>
          </div>
        ) : trainers.length === 0 ? (
          <div className="empty-state">
            <UserCog size={26} />
            <h4>No trainers found</h4>
            <p>Adjust your search filters or add a new trainer profile.</p>
          </div>
        ) : (
          <>
            <div className="table-wrap desktop-only-table">
              <table className="trainer-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Trainer</th>
                    <th>Phone</th>
                    <th>Specialization</th>
                    <th>Assigned Batches</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {trainers.map((t) => (
                    <tr key={t.trainer_id}>
                      <td>
                        <span className="batch-id-chip">{t.employee_code}</span>
                      </td>
                      <td>
                        <div className="cell-primary">{t.name}</div>
                        <span className="cell-secondary">{t.email}</span>
                      </td>
                      <td>{t.phone || "—"}</td>
                      <td>{t.specialization || "—"}</td>
                      <td>
                        {t.batches?.length ? (
                          t.batches
                            .map((b) => `${b.phase_name} · ${b.batch_name}`)
                            .join(", ")
                        ) : (
                          <span className="cell-secondary">None</span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`status-pill ${
                            t.is_active ? "status-success" : "status-neutral"
                          }`}
                        >
                          {t.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="text-right">
                        <div className="table-actions">
                          <button
                            type="button"
                            className="btn btn-xs btn-outline"
                            onClick={() => openEditModal(t)}
                          >
                            <Pencil size={13} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs btn-secondary-light"
                            onClick={() => handleToggleStatus(t)}
                          >
                            {t.is_active ? "Deactivate" : "Activate"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-card-list">
              {trainers.map((t) => (
                <div className="mobile-data-card" key={t.trainer_id}>
                  <div className="mobile-card-top">
                    <div>
                      <strong>{t.name}</strong>
                      <span className="cell-secondary">{t.email}</span>
                    </div>
                    <span
                      className={`status-pill ${
                        t.is_active ? "status-success" : "status-neutral"
                      }`}
                    >
                      {t.is_active ? "Active" : "Inactive"}
                    </span>
                  </div>
                  <div className="history-mobile-meta">
                    <span>Code: {t.employee_code}</span>
                    <span>Spec: {t.specialization || "—"}</span>
                    <span>
                      Batches:{" "}
                      {t.batches?.length
                        ? t.batches
                            .map((b) => `${b.phase_name} ${b.batch_name}`)
                            .join(", ")
                        : "None"}
                    </span>
                  </div>
                  <div className="mobile-card-actions">
                    <button
                      type="button"
                      className="btn btn-xs btn-outline"
                      onClick={() => openEditModal(t)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-secondary-light"
                      onClick={() => handleToggleStatus(t)}
                    >
                      {t.is_active ? "Deactivate" : "Activate"}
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
                <h3>{form.trainer_id ? "Edit Trainer" : "Add Trainer"}</h3>
                <p>Manage trainer profile details and assigned batches.</p>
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

            <form onSubmit={handleSaveTrainer} className="admin-form-stack">
              <div className="admin-form-grid">
                <div className="control-field">
                  <label htmlFor="tr-code">Employee Code</label>
                  <input
                    id="tr-code"
                    type="text"
                    className="search-input"
                    placeholder="e.g. TR-005"
                    value={form.employee_code}
                    onChange={(e) =>
                      setForm({ ...form, employee_code: e.target.value })
                    }
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="tr-name">Full Name *</label>
                  <input
                    id="tr-name"
                    type="text"
                    className="search-input"
                    placeholder="Trainer full name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    required
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="tr-email">Login Email *</label>
                  <input
                    id="tr-email"
                    type="email"
                    className="search-input"
                    placeholder="trainer@gmail.com"
                    value={form.email}
                    onChange={(e) =>
                      setForm({ ...form, email: e.target.value })
                    }
                    required
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="tr-phone">Phone</label>
                  <input
                    id="tr-phone"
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
                  <label htmlFor="tr-spec">Specialization</label>
                  <input
                    id="tr-spec"
                    type="text"
                    className="search-input"
                    placeholder="e.g. Applied AI & Python"
                    value={form.specialization}
                    onChange={(e) =>
                      setForm({ ...form, specialization: e.target.value })
                    }
                  />
                </div>

                <div className="control-field">
                  <label htmlFor="tr-join">Joining Date</label>
                  <input
                    id="tr-join"
                    type="date"
                    className="date-input"
                    value={form.joining_date}
                    onChange={(e) =>
                      setForm({ ...form, joining_date: e.target.value })
                    }
                  />
                </div>
              </div>

              {!form.trainer_id && (
                <div className="control-field">
                  <label htmlFor="tr-password">
                    Initial Password (optional, min 8 characters)
                  </label>
                  <input
                    id="tr-password"
                    type="password"
                    className="search-input"
                    placeholder="Leave blank to assign an undisclosed random hash"
                    value={form.password}
                    onChange={(e) =>
                      setForm({ ...form, password: e.target.value })
                    }
                  />
                </div>
              )}

              <fieldset className="admin-checkbox-fieldset">
                <legend>Assign to Batches</legend>
                <div className="admin-checkbox-grid">
                  {batches
                    .filter(
                      (b) =>
                        b.is_active || form.batch_ids.includes(b.batch_id)
                    )
                    .map((b) => (
                      <label
                        key={b.batch_id}
                        className="admin-checkbox-option"
                      >
                        <input
                          type="checkbox"
                          checked={form.batch_ids.includes(b.batch_id)}
                          onChange={() => toggleBatchSelection(b.batch_id)}
                        />
                        <span>
                          {b.phase_name} — {b.batch_name}
                        </span>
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
                  {saving ? "Saving..." : "Save Trainer"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}

export default AdminTrainers;
