import TaskCreateForm from "@/components/task/taskCreateForm";
import {usePathname, useRouter, useSearchParams} from "next/navigation";
import { goBack } from "@/lib/navigation/back";
import { lastTaskProject } from "@/lib/task/startingProject";
import { taskAddressQuery } from "@/lib/task/taskAddressParams";
import { useTaskAddress } from "@/hooks/useTaskAddress";

export const TaskCreateTask = () => {

    const router = useRouter();
    const pathname = usePathname() || "";
    // A link's fields (?title=…) fill the form, as the dialog's on a computer.
    const params = useSearchParams();
    const { ready, address } = useTaskAddress(taskAddressQuery(params));

    // Created: back to where the form was opened; opened from a link, up to the project the task was just made in
    // (the form notes it before it calls this), or to the tasks when it has none.
    const handleClick = () => {
        const project = lastTaskProject();
        goBack(router, pathname, project ? `/app/project/${project}` : undefined);
    }

    return (
        <div>
            {ready && <TaskCreateForm submitLabel="Create task" address={address} onSuccess={handleClick}/>}
        </div>
    )

}
