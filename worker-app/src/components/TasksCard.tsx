import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Chip, Icon, Surface, Text } from "react-native-paper";
import { todayISO } from "../lib/draft";
import type { PendingPhoto } from "../lib/outbox";
import { formatDate, shiftDate } from "../lib/records/format";
import type { TaskItem } from "../lib/useTasks";
import { useTasks } from "../lib/useTasks";
import type { TaskInput, TaskPerson, TasksAnswer } from "../lib/types";
import { FeatureTip } from "./FeatureTip";
import { SuccessBurst } from "./Trophy";
import { PhotoAdd } from "./PhotoAdd";
import {
  DateField,
  Details,
  EditSheet,
  EditorActions,
  Field,
  Hint,
  Input,
  Muted,
  recordStyles,
} from "./records";
import { ownerColors as c, radius } from "./theme";
import { Button, Tap, TextLink } from "./ui";

/** Open tasks shown before "Show all". */
export const TASKS_SHOWN = 4;

/** "Ravi, Sita" (first names), or "Ravi +2" past two people. */
export function peopleLine(people: TaskPerson[]): string {
  const first = people.map((p) => p.name.split(" ")[0]);
  return first.length > 2
    ? `${first[0]} +${first.length - 1}`
    : first.join(", ");
}

/** The line under a task's title. */
export function taskLine(t: TaskItem, showPeople: boolean): string {
  if (t.done) {
    const when = t.doneOn ? formatDate(t.doneOn) : "";
    if (t.waiting) return `Done ${when} · waiting for signal`;
    return [
      `Done ${when}`,
      t.doneByLabel ? `by ${t.doneByLabel.split(" ")[0]}` : null,
    ]
      .filter(Boolean)
      .join(" ");
  }
  const parts = [
    showPeople ? peopleLine(t.assignees) : null,
    t.dueOn ? `by ${formatDate(t.dueOn)}` : null,
  ];
  return parts.filter(Boolean).join(" · ") || "No date";
}

type Mode =
  | { kind: "view"; task: TaskItem }
  | { kind: "edit"; task: TaskItem | null }
  | { kind: "done"; task: TaskItem }
  | null;

/**
 * Tasks, on their own screen (`/tasks`, opened from the tasks pill on Today;
 * Gagan, Dec 2026: "tasks are long running… latest updates first"). Gagan
 * earlier: "minimal, easy to handle, no clutter";
 * the API holds the rules, this only shows them).
 * An Owner sees every open task and gives tasks with "+ Task"; a Manager
 * sees only the tasks given to them, each with "Mark done" (the day and a
 * photo), and "+ Task" writes one for themselves (no people picker). Edit,
 * delete and "Open again" show only where the API says `canChange`, "Done" where
 * it says `canFinish` (its people, whoever wrote it, or an Owner). Any one
 * of the people on a task finishes it for all; done ones stay below, behind
 * "Done (N)", with who and when.
 */
export function TasksCard({ seed, showAll = false }: { seed?: TasksAnswer | null; showAll?: boolean }) {
  const t = useTasks(seed);
  const [mode, setMode] = useState<Mode>(null);
  const [all, setAll] = useState(showAll);
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A little "Done! 👏" once a task is marked done (Gagan, Dec 2026).
  const [cheer, setCheer] = useState(false);
  const endCheer = useCallback(() => setCheer(false), []);

  if (!t.on) return null;
  const open = t.tasks.filter((x) => !x.done);
  const done = t.tasks.filter((x) => x.done);
  const shown = all ? open : open.slice(0, TASKS_SHOWN);
  const close = () => {
    setMode(null);
    setError(null);
  };
  const run = async (step: Promise<string | null>, onDone?: () => void) => {
    const failed = await step;
    if (failed) setError(failed);
    else {
      close();
      onDone?.();
    }
  };

  const row = (x: TaskItem) => (
    <Tap
      key={x.id}
      accessibilityRole="button"
      accessibilityLabel={`Task: ${x.title}`}
      testID={`task-${x.id}`}
      onPress={() => setMode({ kind: "view", task: x })}
      style={styles.row}
    >
      <Icon
        source={x.done ? "checkbox-marked" : "checkbox-blank-outline"}
        size={22}
        color={x.done ? c.muted : c.primary}
      />
      <View style={styles.rowMain}>
        <Text
          style={[styles.title, x.done && styles.titleDone]}
          numberOfLines={2}
        >
          {x.title}
        </Text>
        <Text style={[styles.sub, x.overdue && styles.late]}>
          {taskLine(x, t.assigns)}
        </Text>
      </View>
      {!x.done && x.canFinish ? (
        <Chip
          compact
          mode="outlined"
          icon="check"
          onPress={() => setMode({ kind: "done", task: x })}
          testID={`task-done-${x.id}`}
          style={styles.doneChip}
          textStyle={styles.doneChipText}
        >
          Done
        </Chip>
      ) : (
        <Icon source="chevron-right" size={20} color={c.muted} />
      )}
    </Tap>
  );

  const sheetTask =
    mode && mode.kind !== "edit" ? mode.task : (mode?.task ?? null);
  return (
    <View style={styles.section} testID="tasks-card">
      <View style={styles.head}>
        {/* On the Tasks screen its header says it already. */}
        {showAll ? (
          <View />
        ) : (
          <Text style={styles.sectionTitle}>
            {t.assigns ? "Tasks" : "Your tasks"}
          </Text>
        )}
        <TextLink
          label="+ Task"
          onPress={() => setMode({ kind: "edit", task: null })}
        />
      </View>
      <FeatureTip id="2026-12-tasks" />
      <Surface elevation={1} style={styles.card}>
        {shown.map(row)}
        {!open.length ? (
          <Muted>
            {t.assigns
              ? "No open tasks. Tap “+ Task” to give a Manager something to do."
              : done.length
                ? "All done."
                : "No tasks. Tap “+ Task” to note something to do."}
          </Muted>
        ) : null}
        {open.length > shown.length ? (
          <TextLink
            label={`Show all (${open.length})`}
            onPress={() => setAll(true)}
          />
        ) : null}
        {done.length ? (
          <TextLink
            label={`${showDone ? "Hide done" : "Done"} (${done.length})`}
            onPress={() => setShowDone((v) => !v)}
          />
        ) : null}
        {showDone ? done.map(row) : null}
      </Surface>

      <EditSheet
        visible={mode !== null}
        title={
          mode?.kind === "edit"
            ? mode.task
              ? "Change task"
              : "New task"
            : mode?.kind === "done"
              ? "Mark done"
              : (sheetTask?.title ?? "Task")
        }
        onClose={close}
        onEdit={
          mode?.kind === "view" && mode.task.canChange && !mode.task.waiting
            ? () => setMode({ kind: "edit", task: mode.task })
            : undefined
        }
      >
        {mode?.kind === "view" ? (
          <TaskDetails
            task={mode.task}
            canReopen={mode.task.canChange}
            onDone={() => setMode({ kind: "done", task: mode.task })}
            onReopen={() => void run(t.save(mode.task.id, { reopen: true }))}
          />
        ) : null}
        {mode?.kind === "edit" ? (
          <TaskForm
            task={mode.task}
            people={t.assignees}
            assigns={t.assigns}
            onSave={(input) => void run(t.save(mode.task?.id ?? null, input))}
            onCancel={() =>
              mode.task ? setMode({ kind: "view", task: mode.task }) : close()
            }
            onDelete={
              mode.task ? () => void run(t.remove(mode.task!.id)) : undefined
            }
          />
        ) : null}
        {mode?.kind === "done" ? (
          <DoneForm
            onSave={(d) => void run(t.complete(mode.task, d), () => setCheer(true))}
            onCancel={() => setMode({ kind: "view", task: mode.task })}
          />
        ) : null}
        <Hint text={error} />
      </EditSheet>
      <SuccessBurst visible={cheer} onEnd={endCheer} />
    </View>
  );
}

/** A task, read only: what, for whom, by when; once done, the photos, day, who and note. */
function TaskDetails(props: {
  task: TaskItem;
  canReopen: boolean;
  onDone: () => void;
  onReopen: () => void;
}) {
  const x = props.task;
  return (
    <View style={recordStyles.editor}>
      <Details
        photos={x.photos.map((p) => p.url)}
        rows={[
          ["For", x.assignees.map((p) => p.name).join(", ")],
          ["Do by", x.dueOn ? formatDate(x.dueOn) : null],
          ["Done", x.done ? taskLine(x, false).replace(/^Done /, "") : null],
          ["Done note", x.doneNote],
          ["Added by", x.enteredByLabel],
        ]}
        note={x.notes}
      />
      {!x.done && x.canFinish ? (
        <Button
          label="Mark done"
          icon="check"
          onPress={props.onDone}
          testID="task-mark-done"
        />
      ) : null}
      {x.done && !x.waiting && props.canReopen ? (
        <TextLink label="Open again" icon="undo" onPress={props.onReopen} />
      ) : null}
    </View>
  );
}

/** Due-day choices: none, today, tomorrow, in a week (and the task's own day when it is none of those). */
export function dueOptions(current: string | null, today = todayISO()) {
  const options = [
    { value: "", en: "No date" },
    { value: today, en: "Today" },
    { value: shiftDate(today, 1), en: "Tomorrow" },
    { value: shiftDate(today, 7), en: "In a week" },
  ];
  if (current && !options.some((o) => o.value === current))
    options.push({ value: current, en: formatDate(current) });
  return options;
}

/** What to do and an optional day; Owners also pick for whom (one or more). A Manager's is for themselves. */
function TaskForm(props: {
  task: TaskItem | null;
  people: TaskPerson[];
  assigns: boolean;
  onSave: (input: TaskInput) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const x = props.task;
  const [title, setTitle] = useState(x?.title ?? "");
  const [notes, setNotes] = useState(x?.notes ?? "");
  const [who, setWho] = useState<string[]>(
    x
      ? x.assignees.map((p) => p.id)
      : props.people.length === 1
        ? [props.people[0].id]
        : [],
  );
  const [due, setDue] = useState(x?.dueOn?.slice(0, 10) ?? "");
  const [hint, setHint] = useState<string | null>(null);
  const toggle = (id: string) =>
    setWho((list) =>
      list.includes(id) ? list.filter((i) => i !== id) : [...list, id],
    );

  function save() {
    if (!title.trim()) return setHint("Write what needs doing.");
    if (props.assigns && !who.length) return setHint("Pick who it is for.");
    props.onSave({
      title: title.trim(),
      notes: notes.trim() || null,
      ...(props.assigns ? { assigneeIds: who } : {}),
      dueOn: due || null,
    });
  }

  return (
    <View style={recordStyles.editor}>
      <Field en="What needs doing">
        <Input
          label="Task"
          value={title}
          onChangeText={setTitle}
          placeholder="e.g. Fix the drip line in Field 2"
        />
      </Field>
      {props.assigns ? (
        <Field en="For">
          {props.people.length ? (
            <View style={styles.chips}>
              {props.people.map((p) => {
                const on = who.includes(p.id);
                return (
                  <Chip
                    key={p.id}
                    mode="outlined"
                    selected={on}
                    accessibilityLabel={p.name}
                    testID={`task-person-${p.id}`}
                    onPress={() => toggle(p.id)}
                    style={[styles.chip, on && styles.chipOn]}
                    selectedColor={on ? c.primary : c.text}
                  >
                    {p.name}
                  </Chip>
                );
              })}
            </View>
          ) : (
            <Muted>No Managers yet. Add one on More → People & roles.</Muted>
          )}
          {props.people.length > 1 ? (
            <Muted>Pick one or more. Any one of them can mark it done.</Muted>
          ) : null}
        </Field>
      ) : null}
      <Field en="Do by">
        <View style={styles.chips}>
          {dueOptions(x?.dueOn?.slice(0, 10) ?? null).map((o) => (
            <Chip
              key={o.value || "none"}
              mode="outlined"
              selected={due === o.value}
              accessibilityLabel={`Do by ${o.en}`}
              onPress={() => setDue(o.value)}
              style={[styles.chip, due === o.value && styles.chipOn]}
              selectedColor={due === o.value ? c.primary : c.text}
            >
              {o.en}
            </Chip>
          ))}
        </View>
      </Field>
      <Field en="Details">
        <Input
          label="Task details"
          value={notes}
          onChangeText={setNotes}
          placeholder="Optional"
          multiline
        />
      </Field>
      <Hint text={hint} />
      <EditorActions
        saveLabel={x ? "Save" : props.assigns ? "Give task" : "Add task"}
        onSave={save}
        onCancel={props.onCancel}
        onDelete={props.onDelete}
      />
    </View>
  );
}

/** Marking done: the day (today by default), at least one photo, and a note if wanted. */
function DoneForm(props: {
  onSave: (d: { doneOn: string; note: string; photos: PendingPhoto[] }) => void;
  onCancel: () => void;
}) {
  const [doneOn, setDoneOn] = useState(todayISO());
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [note, setNote] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  return (
    <View style={recordStyles.editor}>
      <Field en="Done on">
        <DateField value={doneOn} onChange={setDoneOn} />
      </Field>
      <Field en="Photo">
        <PhotoAdd
          photos={photos}
          onChange={setPhotos}
          label="Done photo"
          en="Photo of the finished work"
        />
      </Field>
      <Field en="Note">
        <Input
          label="Done note"
          value={note}
          onChangeText={setNote}
          placeholder="Optional"
          multiline
        />
      </Field>
      <Hint text={hint} />
      <EditorActions
        saveLabel="Mark done"
        onSave={() =>
          photos.length
            ? props.onSave({ doneOn, note, photos })
            : setHint("Add a photo of the finished work.")
        }
        onCancel={props.onCancel}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: c.muted,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  card: {
    borderRadius: radius.lg,
    backgroundColor: c.surface,
    padding: 6,
    gap: 2,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 8,
    minHeight: 48,
    borderRadius: radius.md,
  },
  rowMain: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: "700", color: c.text },
  titleDone: { color: c.muted, fontWeight: "600" },
  sub: { fontSize: 12, color: c.muted },
  late: { color: c.errorText, fontWeight: "700" },
  doneChip: { borderColor: c.primary, minHeight: 36, justifyContent: "center" },
  doneChipText: { color: c.primary, fontWeight: "700" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    borderColor: c.border,
    backgroundColor: c.surface,
    minHeight: 40,
    justifyContent: "center",
  },
  chipOn: { borderColor: c.primary, backgroundColor: c.primaryTint },
});
