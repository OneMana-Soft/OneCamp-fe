import { TaskRoute } from "@/components/rightPanel/taskInfoPanel"

// /app/task/[task-id], by id or key: a server file whose client root is the task panel's module
// (components/task/taskRoute.tsx says why; app/app/task/taskPageOneRoot.test.ts guards it).
export default function Page() {
    return <TaskRoute />
}
