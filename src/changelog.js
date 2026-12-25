import { supabase } from './supabase'

// Turns a changelog written for the Breeze app (Markdown) into the site's sections: "## " starts
// an area, "### " a kind of change (New, Changed...), a bold line a topic, and "- " is one change.
export function parseChangelog(markdown) {
  const sections = []
  let section = null
  let group = null
  let topic = null

  for (const rawLine of String(markdown ?? '').split(/\r?\n/)) {
    const line = rawLine.trim()
    const area = /^##\s+(.+)$/.exec(line)
    const kind = /^###\s+(.+)$/.exec(line)
    const bold = /^\*\*(.+)\*\*$/.exec(line)
    const change = /^-\s+(.+)$/.exec(line)

    if (area) {
      section = { heading: area[1], items: [], groups: [] }
      sections.push(section)
      group = null
      topic = null
    } else if (section && kind) {
      group = { heading: kind[1], topics: [] }
      section.groups.push(group)
      topic = null
    } else if (section && (bold || change)) {
      if (!group) {
        group = { heading: null, topics: [] }
        section.groups.push(group)
      }
      if (bold || !topic) {
        topic = { heading: bold ? bold[1] : null, items: [] }
        group.topics.push(topic)
      }
      if (change) {
        topic.items.push(change[1])
        section.items.push(change[1])
      }
    }
  }

  return sections.filter((entry) => entry.items.length > 0)
}

// The same changelog the Breeze app shows. Null when it can't be read or isn't published.
export async function fetchChangelog(version) {
  const { data, error } = await supabase
    .from('launcher_changelog')
    .select('body')
    .eq('version', version.replace(/^v/, ''))
    .maybeSingle()
  if (error || !data) {
    return null
  }
  const sections = parseChangelog(data.body)
  return sections.length > 0 ? sections : null
}
