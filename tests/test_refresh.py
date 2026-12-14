import io
import unittest
import zipfile
from scripts.refresh import collect, seconds


def feed(arrival='24:12:00'):
    raw = io.BytesIO()
    with zipfile.ZipFile(raw, 'w') as z:
        for key, table in {
            'feed_info':'feed_start_date,feed_end_date,feed_version\n20261130,20270221,sample',
            'agency':'agency_timezone\nAmerica/Halifax',
            'stops':'stop_id,stop_name,stop_lat,stop_lon,parent_station\nA,A,44,-63,\nB,B,44,-63,',
            'routes':'route_id,route_short_name,route_long_name,route_type\nr,r,Boat,4',
            'calendar':'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date',
            'calendar_dates':'service_id,date,exception_type\ns,20261220,1',
            'trips':'trip_id,route_id,service_id,trip_headsign\nt,r,s,Boat',
            'stop_times':('trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type,timepoint\n'
                          't,24:01:00,24:02:00,A,1,0,1,1\nt,'+arrival+',24:13:00,B,2,1,0,0')
        }.items():
            z.writestr(key+'.txt',table)
    return raw.getvalue()


class Refresh(unittest.TestCase):
    def test_time_validation(self):
        self.assertEqual(seconds(' 25:01:03'),90063)
        for text in ['48:00:00','00:60:00','10:22:60','-1:01:00']:
            with self.assertRaises(ValueError):
                seconds(text)

    def test_valid_overnight_exception(self):
        snapshot = collect(feed())
        self.assertEqual(snapshot['trips'][0][4],86460)
        self.assertEqual(snapshot['patterns'][0],[('A',0,60,2),('B',660,720,5)])
        self.assertEqual(snapshot['services']['s'][3]['2026-12-20'], 1)

    def test_reject_unordered_stops(self):
        with self.assertRaises(ValueError):
            collect(feed('23:10:50'))
