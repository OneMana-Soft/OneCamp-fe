import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {ForwardFields} from "@/components/dialog/forwardFields";
import {useForwardDraft} from "@/components/dialog/useForwardDraft";
import type {ForwardSource} from "@/lib/chat/forwardSource";


interface FileDialogProps {
    /** The message forwarded, by its kind (lib/chat/forwardSource). */
    source: ForwardSource;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export const ForwardMessage = ({ source, open, onOpenChange }: FileDialogProps) => {

    // The draft is this dialog's: it starts empty each time Forward is chosen,
    // and goes when the dialog does (components/dialog/useForwardDraft).
    const draft = useForwardDraft(source, () => onOpenChange(false))

    return (
        <Dialog open={open} onOpenChange={onOpenChange}  >
            <DialogContent className="max-w-[95vw] md:max-w-[35vw]">
                <DialogHeader>
                    <DialogTitle>Forward this message</DialogTitle>
                    <DialogDescription >
                    </DialogDescription>
                </DialogHeader>
                <ForwardFields draft={draft} toggleToolbar />
                <DialogFooter>
                    <Button onClick={() => draft.send()}
                    disabled={draft.recipients.length == 0 || draft.previewLoading} busy={draft.sending}
                    >
                        Forward
                    </Button>
                </DialogFooter>
            </DialogContent>


        </Dialog>
    );
};
