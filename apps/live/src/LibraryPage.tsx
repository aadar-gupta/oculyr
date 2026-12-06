import { ListItem, Page, VerticalList } from '@wearables-ui-toolkit/mrbd'
import { useNavigate } from 'react-router-dom'
import { SAMPLE_SCRIPTS } from './samples'
import speechIcon from '@wearables-ui-toolkit/icons/svg/speechbubble__filled.svg'
import songIcon from './assets/song-note.svg'
import { supportsBpm } from './content-policy'

export function LibraryPage() {
  const navigate = useNavigate()
  return (
    <Page headerText="Select track" headerMetadata="Local samples" enableSystemBarInset={false}>
        <VerticalList insetForHeader ariaLabel="Sample scripts">
          {SAMPLE_SCRIPTS.map((script, index) => (
            <ListItem
              key={script.id}
              title={`${script.title} `}
              icon={supportsBpm(script) ? songIcon : speechIcon}
              subtitle={`${supportsBpm(script) ? 'Song' : 'Speech'} · ${script.description}`}
              data-oculyr-primary={index === 0 ? '' : undefined}
              onClick={() => navigate(`/scripts/${script.id}`)}
            />
          ))}
        </VerticalList>
    </Page>
  )
}
