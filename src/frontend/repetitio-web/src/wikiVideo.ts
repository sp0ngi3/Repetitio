export function readWikiVideoUrl(value: string) {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

const youtubeHosts = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "www.youtube-nocookie.com", "youtube-nocookie.com"]);

export function getWikiYouTubeEmbed(url: URL) {
  if (url.port || (url.hostname !== "youtu.be" && !youtubeHosts.has(url.hostname))) return null;
  const [route, video] = url.pathname.slice(1).split("/");
  const id = url.hostname === "youtu.be" ? route
    : route === "watch" ? url.searchParams.get("v")
    : ["embed", "shorts", "live"].includes(route) ? video : null;
  if (!id || !/^[\w-]{11}$/.test(id)) return null;

  const embed = new URL(`https://www.youtube-nocookie.com/embed/${id}`);
  const time = url.searchParams.get("start") ?? url.searchParams.get("t") ?? "";
  const parts = time.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  const seconds = /^\d+$/.test(time) ? Number(time)
    : parts ? Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0) : 0;
  if (Number.isSafeInteger(seconds) && seconds > 0) embed.searchParams.set("start", String(seconds));
  return embed.href;
}
