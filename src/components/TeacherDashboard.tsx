import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import {
  CLASS_NAME_MAX_LENGTH,
  formatRelativeTime,
  sortClassesByLastAccessed,
  validateClassName,
  type TeacherClass,
} from "../lib/classes";
import { Brand } from "./Brand";
import { TeacherExercises } from "./TeacherExercises";
import { ClassWorkspace } from "./ClassWorkspace";
import { summarizeReading, useReadingOverview } from "../lib/reading-overview";
import { confirmDiscardDraft } from "../lib/unsaved";

interface TeacherDashboardProps {
  client: SupabaseClient;
  user: User;
}

const classColumns = "id, teacher_id, name, created_at, last_accessed_at";

interface SupabaseDataError {
  code?: string;
  message: string;
}

type ClassOperation = "load" | "create" | "open";

function getClassError(
  error: SupabaseDataError,
  operation: ClassOperation,
): string {
  if (error.code === "42P01" || error.code === "PGRST205") {
    return "Class storage is not ready yet. Apply the included Supabase migration, then try again.";
  }

  if (error.code === "42501") {
    return operation === "create"
      ? "Your account does not have permission to create classes."
      : "Your account does not have access to that class.";
  }

  if (error.code === "PGRST116" && operation === "open") {
    return "That class could not be found or is no longer available.";
  }

  if (error.message.toLowerCase().includes("fetch")) {
    return "We could not reach Supabase. Check your connection and try again.";
  }

  const fallback = {
    load: "Something went wrong while loading your classes. Please try again.",
    create: "Something went wrong while creating the class. Please try again.",
    open: "Something went wrong while opening the class. Please try again.",
  };

  return fallback[operation];
}

export function TeacherDashboard({ client, user }: TeacherDashboardProps) {
  const [page, setPage] = useState<"classes" | "practices">("classes");
  const practicesHeading = useRef<HTMLHeadingElement>(null);
  const [classes, setClasses] = useState<TeacherClass[]>([]);
  const [loadingClasses, setLoadingClasses] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [className, setClassName] = useState("");
  const [search, setSearch] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [openingClassId, setOpeningClassId] = useState<number | null>(null);
  const [selectedClass, setSelectedClass] = useState<TeacherClass | null>(null);
  const [classEdit, setClassEdit] = useState<"rename" | "delete" | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteValue, setDeleteValue] = useState("");
  const [classEditError, setClassEditError] = useState<string | null>(null);
  const [savingClass, setSavingClass] = useState(false);
  useEffect(() => { setClassEdit(null); setClassEditError(null); }, [selectedClass?.id]);
  const [signingOut, setSigningOut] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const createDialog = useRef<HTMLDialogElement>(null);
  const createTile = useRef<HTMLButtonElement>(null);
  const menuHeading = useRef<HTMLHeadingElement>(null);
  const workspaceHeading = useRef<HTMLHeadingElement>(null);
  const returningToMenu = useRef(false);

  const loadClasses = useCallback(async () => {
    setLoadingClasses(true);
    setLoadError(null);

    const { data, error } = await client
      .from("classes")
      .select(classColumns)
      .eq("teacher_id", user.id)
      .order("last_accessed_at", { ascending: false })
      .order("id", { ascending: false });

    if (error) {
      setLoadError(getClassError(error, "load"));
      setLoadingClasses(false);
      return;
    }

    setClasses(sortClassesByLastAccessed((data ?? []) as TeacherClass[]));
    setLoadingClasses(false);
  }, [client, user.id]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Workspace pages are history entries, so the browser's back button steps
  // between My Classrooms and My Practices instead of leaving the signed-in app.
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const next = event.state?.page === "practices" ? "practices" : "classes";
      setPage(next);
      if (next === "practices") setSelectedClass(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function showPage(next: "classes" | "practices") {
    if (next !== page) {
      // Leaving My Practices with an unsaved studio draft asks first.
      if (!confirmDiscardDraft()) return false;
      window.history.pushState({ ...window.history.state, page: next, studio: false }, "", window.location.href);
    }
    setPage(next);
    setSelectedClass(null);
    return true;
  }

  useEffect(() => {
    if (page === "practices") {
      practicesHeading.current?.focus();
      return;
    }
    if (selectedClass) {
      workspaceHeading.current?.focus();
      return;
    }

    if (returningToMenu.current) {
      menuHeading.current?.focus();
      returningToMenu.current = false;
    }
  }, [selectedClass, page]);

  function openCreateDialog() {
    if (openingClassId !== null) {
      return;
    }

    setClassName("");
    setCreateError(null);
    setActionError(null);
    setNotice(null);
    createDialog.current?.showModal();
  }

  function closeCreateDialog() {
    if (!creating) {
      createDialog.current?.close();
    }
  }

  function handleDialogClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) {
      closeCreateDialog();
    }
  }

  async function handleCreateClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (creating) {
      return;
    }

    const validationError = validateClassName(className);

    if (validationError) {
      setCreateError(validationError);
      return;
    }

    setCreating(true);
    setCreateError(null);
    const trimmedName = className.trim();

    const { data, error } = await client
      .from("classes")
      .insert({ name: trimmedName })
      .select(classColumns)
      .single();

    if (error) {
      setCreateError(getClassError(error, "create"));
      setCreating(false);
      return;
    }

    const createdClass = data as TeacherClass;
    setClasses((currentClasses) =>
      sortClassesByLastAccessed([createdClass, ...currentClasses]),
    );
    setNotice(`Class "${createdClass.name}" was created.`);
    setClock(Date.now());
    setCreating(false);
    createDialog.current?.close();
  }

  async function handleOpenClass(classToOpen: TeacherClass) {
    if (openingClassId !== null) {
      return;
    }

    setOpeningClassId(classToOpen.id);
    setActionError(null);
    setNotice(null);
    const accessedAt = new Date().toISOString();

    const { data, error } = await client
      .from("classes")
      .update({ last_accessed_at: accessedAt })
      .eq("id", classToOpen.id)
      .eq("teacher_id", user.id)
      .select(classColumns)
      .single();

    if (error) {
      setActionError(getClassError(error, "open"));
      setOpeningClassId(null);
      return;
    }

    const openedClass = data as TeacherClass;
    setClasses((currentClasses) =>
      sortClassesByLastAccessed(
        currentClasses.map((teacherClass) =>
          teacherClass.id === openedClass.id ? openedClass : teacherClass,
        ),
      ),
    );
    setSelectedClass(openedClass);
    setPage("classes");
    setClock(Date.now());
    setOpeningClassId(null);
  }

  async function handleRenameClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedClass || savingClass) return;
    const validationError = validateClassName(renameValue);
    if (validationError) {
      setClassEditError(validationError);
      return;
    }
    setSavingClass(true);
    const { data, error } = await client
      .from("classes")
      .update({ name: renameValue.trim() })
      .eq("id", selectedClass.id)
      .eq("teacher_id", user.id)
      .select(classColumns)
      .single();
    setSavingClass(false);
    if (error) {
      setClassEditError("We could not rename the class. Please try again.");
      return;
    }
    const renamed = data as TeacherClass;
    setSelectedClass(renamed);
    setClasses((current) => current.map((item) => (item.id === renamed.id ? renamed : item)));
    setClassEdit(null);
  }

  async function handleDeleteClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedClass || savingClass || deleteValue.trim() !== selectedClass.name) return;
    setSavingClass(true);
    const { error, count } = await client
      .from("classes")
      .delete({ count: "exact" })
      .eq("id", selectedClass.id)
      .eq("teacher_id", user.id);
    setSavingClass(false);
    if (error || count === 0) {
      setClassEditError("We could not delete the class. Please try again.");
      return;
    }
    const removedName = selectedClass.name;
    setClasses((current) => current.filter((item) => item.id !== selectedClass.id));
    setClassEdit(null);
    setSelectedClass(null);
    returningToMenu.current = true;
    setNotice(`“${removedName}” was deleted.`);
    overview.refresh();
  }

  async function handleSignOut() {
    if (signingOut || !confirmDiscardDraft()) {
      return;
    }

    setSigningOut(true);
    setActionError(null);

    const { error } = await client.auth.signOut({ scope: "local" });

    if (error) {
      setActionError("We could not sign you out. Please try again.");
      setSigningOut(false);
    }
  }

  function handleBackToClasses() {
    if (!showPage("classes")) return;
    returningToMenu.current = true;
    setActionError(null);
    overview.refresh();
  }

  const overview = useReadingOverview(client,classes.map(c=>c.id));
  const firstLetter = user.email?.charAt(0).toUpperCase() ?? "T";

  return (
    <main className="teacher-shell teacher-theme design-dashboard">
      <nav className="teacher-nav" aria-label="Teacher navigation">
        <div className="nav-brand"><Brand /><span className="role-badge">Teacher portal</span></div>
        <div className="teacher-nav-actions">
          <div className="teacher-account" title={user.email ?? "Teacher account"}>
            <span className="teacher-avatar" aria-hidden="true">
              {firstLetter}
            </span>
            <span className="teacher-email">{user.email ?? "Teacher account"}</span>
          </div>
          <button
            className="text-button"
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
          >
            {signingOut ? "Signing out..." : "Sign out"}
          </button>
        </div>
      </nav>

      <aside className="app-sidebar" aria-label="Workspace navigation"><button className={page === "classes" ? "is-active" : ""} aria-current={page === "classes" ? "page" : undefined} onClick={handleBackToClasses}><img src="/design/classes.svg" alt=""/>My Classrooms</button><button className={page === "practices" ? "is-active" : ""} aria-current={page === "practices" ? "page" : undefined} onClick={() => showPage("practices")}><img src="/design/exercise.svg" alt=""/>My Practices</button><a href="/"><img src="/design/dashboard.svg" alt=""/>About Dot Reading</a><div className="sidebar-help"><strong>Make reading click</strong><p>Invite students in My Classrooms and share word quests from My Practices.</p></div></aside>
      {page === "practices" ? (
        <section className="class-workspace" aria-labelledby="practices-heading">
          <h1 ref={practicesHeading} id="practices-heading" tabIndex={-1}>My Practices</h1>
          {loadingClasses ? <p role="status">Loading classrooms...</p> : loadError ? <div role="alert"><p>{loadError}</p><button className="secondary-button" onClick={loadClasses}>Try again</button></div> : <TeacherExercises client={client} classes={classes}/>}
        </section>
      ) : selectedClass ? (
        <section className="class-workspace" aria-labelledby="class-heading">
          <button
            className="back-button"
            type="button"
            onClick={handleBackToClasses}
          >
            <span aria-hidden="true">&larr;</span> All classes
          </button>

          <h1 ref={workspaceHeading} id="class-heading" tabIndex={-1}>
            {selectedClass.name}
          </h1>
          <div className="class-settings">
            {classEdit === "rename" ? (
              <form className="class-settings-form" onSubmit={handleRenameClass} noValidate>
                <label htmlFor="rename-class">New class name</label>
                <input id="rename-class" value={renameValue} maxLength={CLASS_NAME_MAX_LENGTH} autoComplete="off" disabled={savingClass}
                  onChange={(event) => { setRenameValue(event.target.value); setClassEditError(null); }} autoFocus />
                <button className="primary-button" type="submit" disabled={savingClass}>{savingClass ? "Saving..." : "Save name"}</button>
                <button className="text-button" type="button" disabled={savingClass} onClick={() => setClassEdit(null)}>Cancel</button>
              </form>
            ) : classEdit === "delete" ? (
              <form className="class-settings-form exercise-confirm" onSubmit={handleDeleteClass} noValidate>
                <p>Deleting “{selectedClass.name}” removes every student from it and permanently deletes its practices, student work, and invitations. Students keep their accounts. This cannot be undone.</p>
                <label htmlFor="delete-class">Type the class name to confirm</label>
                <input id="delete-class" value={deleteValue} autoComplete="off" disabled={savingClass}
                  onChange={(event) => { setDeleteValue(event.target.value); setClassEditError(null); }} autoFocus />
                <button className="secondary-button danger-button" type="submit" disabled={savingClass || deleteValue.trim() !== selectedClass.name}>{savingClass ? "Deleting..." : "Delete class"}</button>
                <button className="text-button" type="button" disabled={savingClass} onClick={() => setClassEdit(null)}>Cancel</button>
              </form>
            ) : (
              <>
                <button className="text-button" type="button" onClick={() => { setClassEdit("rename"); setRenameValue(selectedClass.name); setClassEditError(null); }}>Rename class</button>
                <button className="text-button danger-button" type="button" onClick={() => { setClassEdit("delete"); setDeleteValue(""); setClassEditError(null); }}>Delete class</button>
              </>
            )}
            {classEditError && <p className="error-message" role="alert">{classEditError}</p>}
          </div>
          <p>
            Manage your students and follow their reading progress.
          </p>
          <time dateTime={selectedClass.last_accessed_at}>
            Last accessed: {formatRelativeTime(selectedClass.last_accessed_at, clock)}
          </time>
          <ClassWorkspace key={selectedClass.id} client={client} classId={selectedClass.id} onOpenPractices={() => showPage("practices")} />
          {actionError && (
            <p className="error-message workspace-message" aria-live="polite">
              {actionError}
            </p>
          )}
        </section>
      ) : (
        <section className="class-menu" aria-labelledby="classes-heading">
          <header className="class-menu-heading">
            <div>

              <h1 ref={menuHeading} id="classes-heading" tabIndex={-1}>
                My Classrooms
              </h1>
              <p>Manage your reading classes, students, and word quests.</p>
            </div>
            <button ref={createTile} className="primary-button create-class-button" onClick={openCreateDialog} disabled={openingClassId !== null}><img src="/design/plus.svg" alt=""/>Create New Class</button>
          </header>

          {!loadingClasses && !loadError && <><div className="metric-grid dashboard-metrics"><article><span>Active classrooms</span><strong>{classes.length}</strong><small>Your reading spaces</small></article><article><span>Enrolled students</span><strong>{overview.loading || overview.error ? "—" : overview.summary.students}</strong><small>Across your classrooms</small></article><article><span>Completed activities</span><strong>{overview.loading || overview.error ? "—" : overview.summary.completed}</strong><small>On active practices</small></article></div>{overview.error && <p role="alert">{overview.error} <button className="text-button" onClick={overview.refresh}>Retry statistics</button></p>}<label className="search-field"><img src="/design/search.svg" alt=""/><span className="sr-only">Find a class</span><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find a classroom..."/></label></>}
          <div className="menu-message" aria-live="polite" aria-atomic="true">
            {actionError && <p className="error-message">{actionError}</p>}
            {notice && <p className="success-message">{notice}</p>}
          </div>

          {loadingClasses ? (
            <div className="class-status" aria-busy="true">
              <span className="loader" aria-hidden="true" />
              <p>Loading your classes...</p>
            </div>
          ) : loadError ? (
            <div className="class-status class-status-error" role="alert">
              <h2>We could not load your classes</h2>
              <p>{loadError}</p>
              <button className="secondary-button" type="button" onClick={loadClasses}>
                Try again
              </button>
            </div>
          ) : (
            <>
              {classes.length === 0 && (
                <p className="empty-class-copy">
                  You do not have any classes yet. Create your first one below.
                </p>
              )}
              {classes.length>0 && !classes.some(c=>c.name.toLowerCase().includes(search.toLowerCase())) && <p>No classrooms match your search.</p>}
              <ul className="class-grid" aria-label="Teacher classes">
                {classes.filter(c=>c.name.toLowerCase().includes(search.toLowerCase())).map((teacherClass) => (
                  <li key={teacherClass.id}>
                    <button
                      className="class-tile existing-class-tile"
                      type="button"
                      onClick={() => void handleOpenClass(teacherClass)}
                      disabled={openingClassId !== null}
                    >
                      <span className="class-tile-topline"><span className="status-badge">Active</span><img src="/design/chevron-right.svg" alt=""/></span>
                      <span className="class-tile-name">{teacherClass.name}</span>
                      {!overview.loading && !overview.error && <span className="class-metrics"><span><img src="/design/users.svg" alt=""/>{(count => `${count} ${count === 1 ? "student" : "students"}`)(overview.members.filter(m=>m.class_id===teacherClass.id).length)}</span><span>Practice completion <strong>{summarizeReading(overview.members.filter(m=>m.class_id===teacherClass.id),overview.assignments.filter(a=>a.class_id===teacherClass.id),overview.progress).rate}%</strong></span><progress aria-label={`${teacherClass.name} practice completion`} value={summarizeReading(overview.members.filter(m=>m.class_id===teacherClass.id),overview.assignments.filter(a=>a.class_id===teacherClass.id),overview.progress).rate} max={100}/></span>}
                      <time
                        className="class-tile-detail"
                        dateTime={teacherClass.last_accessed_at}
                      >
                        Last accessed:{" "}
                        {openingClassId === teacherClass.id
                          ? "opening..."
                          : formatRelativeTime(teacherClass.last_accessed_at, clock)}
                      </time>
                    </button>
                  </li>
                ))}
                <li>
                  <button
                    className="class-tile create-class-tile"
                    type="button"
                    onClick={openCreateDialog}
                    disabled={openingClassId !== null}
                  >
                    <span className="create-icon" aria-hidden="true">+</span>
                    <span className="class-tile-name">Create a class</span>
                    <span className="class-tile-detail">Start a new reading space</span>
                  </button>
                </li>
              </ul>
            </>
          )}
        </section>
      )}

      <dialog
        ref={createDialog}
        className="create-dialog"
        aria-labelledby="create-class-heading"
        aria-describedby="create-class-description"
        onCancel={(event) => {
          if (creating) {
            event.preventDefault();
          }
        }}
        onClose={() => {
          setClassName("");
          setCreateError(null);
          createTile.current?.focus();
        }}
        onClick={handleDialogClick}
      >
        <form className="create-class-form" onSubmit={handleCreateClass} noValidate>
          <p className="eyebrow">New class</p>
          <h2 id="create-class-heading">Create a class</h2>
          <p id="create-class-description">
            Give the class a name your students and you will recognize.
          </p>
          <div className="field">
            <label htmlFor="class-name">Class name</label>
            <input
              id="class-name"
              name="class-name"
              type="text"
              autoComplete="off"
              maxLength={CLASS_NAME_MAX_LENGTH}
              placeholder="For example, English 9"
              value={className}
              onChange={(event) => {
                setClassName(event.target.value);
                setCreateError(null);
              }}
              disabled={creating}
              aria-invalid={Boolean(createError)}
              aria-describedby={createError ? "class-name-error" : undefined}
              autoFocus
              required
            />
          </div>
          <div className="dialog-message" aria-live="polite">
            {createError && (
              <p id="class-name-error" className="error-message">
                {createError}
              </p>
            )}
          </div>
          <div className="dialog-actions">
            <button
              className="secondary-button"
              type="button"
              onClick={closeCreateDialog}
              disabled={creating}
            >
              Cancel
            </button>
            <button className="primary-button" type="submit" disabled={creating}>
              {creating ? "Creating..." : "Create class"}
            </button>
          </div>
        </form>
      </dialog>
    </main>
  );
}
