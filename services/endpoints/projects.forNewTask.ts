// The projects area's new-task slice (UX-PROJECTS-H2; backend GET /project/forNewTask):
// the projects the caller may add tasks to. A slice of its own (services/endpoints/<area>.<slice>.ts):
// projects.ts loads with the task page, My tasks and the projects list, and the lazy
// pickers that read this need none of it.
export enum ProjectsNewTask {
    ForNewTask = "/project/forNewTask",
}
