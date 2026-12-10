import { t as translateNow } from "@/lib/i18n";
import type { StoreOperationAction, StoreOperationStatus } from "@/lib/shared/contracts/apps";

export function isStoreOperationActiveStatus(status: StoreOperationStatus) {
  return status === "queued" || status === "running";
}

export function getStoreOperationActionLabel(action: StoreOperationAction) {
  if (action === "install") return translateNow("Installing");
  if (action === "update") return translateNow("Updating");
  if (action === "redeploy") return translateNow("Redeploying");
  if (action === "uninstall") return translateNow("Uninstalling");
  if (action === "start") return translateNow("Starting");
  if (action === "stop") return translateNow("Stopping");
  if (action === "restart") return translateNow("Restarting");
  return translateNow("Checking updates");
}

export function getStoreOperationLabel(input: {
  action: StoreOperationAction;
  status: StoreOperationStatus;
}) {
  if (input.status === "queued") return translateNow("Queued");
  if (input.status === "running") return getStoreOperationActionLabel(input.action);
  if (input.status === "success") return translateNow("Completed");
  return translateNow("Failed");
}
