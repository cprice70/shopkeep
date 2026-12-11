import { channelLabel } from "@/lib/display-labels";
import { Badge } from "./Badge";

export function ChannelBadge({ channel }: { channel: string | null }) {
  return <Badge tone="channel">{channelLabel(channel)}</Badge>;
}
