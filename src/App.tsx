import TrackProof from './pages/TrackProof';
import React from 'react';
import { Routes, Route } from 'react-router-dom';
import { Analytics } from '@vercel/analytics/react';
import MainApp from './MainApp';

import { Trails } from './pages/Trails';
import { Events } from './pages/Events';
import { TrackPage } from './pages/Track';
import { TracksPage } from './pages/TracksPage';
import { Live } from './pages/Live';
import { Status } from './pages/Status';
import { Profile } from './pages/Profile';
import { Guide } from './pages/Guide';
import { GroupPage } from './pages/GroupPage';
import { UserPage } from './pages/UserPage';
import { EventPage } from './pages/EventPage';
import Spots from './pages/Spots';
import SpotDetail from './pages/SpotDetail';
import Posts from './pages/Posts';
import Everpeace from './pages/Everpeace';
import { Trackathons } from './pages/Trackathons';
import { TrackathonDetail } from './pages/TrackathonDetail';
import { Tracking } from './pages/Tracking';
import { TrailDetail } from './pages/TrailDetail';
import Explore from './pages/Explore';
import { ObjectJourney } from './pages/ObjectJourney';
import { ObjectTracking } from './pages/ObjectTracking';
import SpotCheckIn from './pages/SpotCheckIn';

import { NotificationProvider } from './context/NotificationContext';
import { StatsProvider } from './context/StatsContext';
import Store from './components/Store';
import { Layout } from './components/Layout';
import './styles/UXOverrides.css';
import './styles/ActivityUXPolish.css';

function App() {
  return (
    <NotificationProvider>
      <StatsProvider>
        <Store>
          <Layout>
            <Routes>
              <Route path="/mcp/verify" element={<TrackProof />} />
              <Route path="/" element={<MainApp />} />
              <Route path="/tracking" element={<Tracking />} />
              <Route path="/object/:objectId" element={<ObjectJourney />} />
              <Route path="/objects" element={<ObjectTracking />} />
              <Route path="/explore" element={<Explore />} />
              <Route path="/trails" element={<Trails />} />
              <Route path="/trail/:trailId" element={<TrailDetail />} />
              <Route path="/events" element={<Events />} />
              <Route path="/track/:trackId" element={<TrackPage />} />
              <Route path="/event/:eventId" element={<EventPage />} />
              <Route path="/live/:liveId" element={<Live />} />
              <Route path="/status" element={<Status />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/guide" element={<Guide />} />
              <Route path="/group/:groupId" element={<GroupPage />} />
              <Route path="/user/:userKey" element={<UserPage />} />
              <Route path="/history" element={<TracksPage />} />
              <Route path="/tracks/:userId" element={<TracksPage />} />
              <Route path="/spots" element={<Spots />} />
              <Route path="/check-in/:spotId" element={<SpotCheckIn />} />
              <Route path="/spots/:spotId" element={<SpotDetail />} />
              <Route path="/posts" element={<Posts />} />
              <Route path="/everpeace" element={<Everpeace />} />
              <Route path="/trackathons" element={<Trackathons />} />
              <Route path="/trackathon/:trackathonId" element={<TrackathonDetail />} />
            </Routes>
          </Layout>
        </Store>
        <Analytics />
      </StatsProvider>
    </NotificationProvider>
  );
}

export default App;

