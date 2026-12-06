import { Button, ButtonRail, ListItem, Page, VerticalList } from '@wearables-ui-toolkit/mrbd'
import { useNavigate } from 'react-router-dom'
import { SAMPLE_SCRIPTS } from './samples'

export function LibraryPage() {
  const navigate = useNavigate()
  return (
    <Page headerText="Home" headerMetadata="Local samples" enableSystemBarInset={false}>
      <div className="live-action-shell">
        <VerticalList insetForHeader ariaLabel="Sample scripts">
          {SAMPLE_SCRIPTS.map((script, index) => (
            <ListItem
              key={script.id}
              title={`${script.title} `}
              subtitle={script.description}
              data-oculyr-primary={index === 0 ? '' : undefined}
              onClick={() => navigate(`/scripts/${script.id}`)}
            />
          ))}
        </VerticalList>
        <div className="live-action-dock">
          <ButtonRail><Button title="Settings" onClick={() => navigate('/settings')} /></ButtonRail>
        </div>
      </div>
    </Page>
  )
}
