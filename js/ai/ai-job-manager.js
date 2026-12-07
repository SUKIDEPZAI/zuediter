export const JOB_STATUS = {
  QUEUED: "queued",
  PREPARING: "preparing",
  PROCESSING: "processing",
  COMPLETED: "completed",
  FAILED: "failed",
  CANCELLED: "cancelled",
};

export class AIJobManager {
  constructor({ defaultTimeoutMs = 90000 } = {}) {
    this.defaultTimeoutMs = defaultTimeoutMs;
    this.jobs = new Map();
    this.listeners = new Set();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    const snapshot = this.list();
    for (const fn of this.listeners) {
      try {
        fn(snapshot);
      } catch {}
    }
  }

  list() {
    return [...this.jobs.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  get(jobId) {
    return this.jobs.get(jobId) || null;
  }

  async runJob({ type, label = type, timeoutMs = this.defaultTimeoutMs, executor }) {
    const id = `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const controller = new AbortController();
    const job = {
      id,
      type,
      label,
      status: JOB_STATUS.QUEUED,
      progress: null, // null = indeterminate when real progress is unavailable
      message: "Đang xếp hàng...",
      createdAt: Date.now(),
      startedAt: null,
      completedAt: null,
      error: null,
      result: null,
      controller,
    };
    this.jobs.set(id, job);
    this.emit();

    const timer = setTimeout(() => {
      if (!controller.signal.aborted) {
        controller.abort(new Error(`Tác vụ AI "${label}" đã hết thời gian chờ (${Math.round(timeoutMs / 1000)}s).`));
      }
    }, timeoutMs);

    try {
      job.status = JOB_STATUS.PREPARING;
      job.startedAt = Date.now();
      job.message = "Đang chuẩn bị dữ liệu...";
      this.emit();

      const updateProgress = (pct, msg) => {
        if (controller.signal.aborted) return;
        job.status = JOB_STATUS.PROCESSING;
        job.progress = typeof pct === "number" && Number.isFinite(pct)
          ? Math.max(0, Math.min(1, pct))
          : null;
        if (msg) job.message = msg;
        this.emit();
      };

      const result = await executor({
        signal: controller.signal,
        updateProgress,
      });

      if (controller.signal.aborted) {
        throw controller.signal.reason || new DOMException("Đã hủy tác vụ AI", "AbortError");
      }

      job.status = JOB_STATUS.COMPLETED;
      job.progress = 1;
      job.completedAt = Date.now();
      job.result = result;
      job.message = "Hoàn tất";
      this.emit();
      return result;
    } catch (err) {
      if (err?.name === "AbortError" || controller.signal.aborted) {
        job.status = JOB_STATUS.CANCELLED;
        job.error = err?.message || "Người dùng đã hủy tác vụ";
        job.message = "Đã hủy";
      } else {
        job.status = JOB_STATUS.FAILED;
        job.error = err?.message || "Tác vụ AI thất bại";
        job.message = job.error;
      }
      job.completedAt = Date.now();
      this.emit();
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  cancelJob(jobId) {
    const job = this.jobs.get(jobId);
    if (!job || [JOB_STATUS.COMPLETED, JOB_STATUS.FAILED, JOB_STATUS.CANCELLED].includes(job.status)) {
      return false;
    }
    job.controller.abort(new DOMException("Người dùng đã hủy tác vụ", "AbortError"));
    return true;
  }

  clearFinished() {
    for (const [id, job] of this.jobs.entries()) {
      if ([JOB_STATUS.COMPLETED, JOB_STATUS.FAILED, JOB_STATUS.CANCELLED].includes(job.status)) {
        this.jobs.delete(id);
      }
    }
    this.emit();
  }
}
