"""Write candles.json (hourly PAXGUSD bars for the Time Machine) from the saved
output of the Gemini gemini_list_candles PAXGUSD 1hr tool.
Usage: python3 -I tools/candles.py <saved tool output file>"""
import json, os, sys
t = open(sys.argv[1], encoding="utf-8").read()
a = json.loads(t[t.find("["):t.rfind("]") + 1])
a = sorted((x for x in a if isinstance(x, list) and len(x) >= 5), key=lambda x: x[0])
bars = [[int(x[0]) // 1000, x[1], x[2], x[3], x[4]] for x in a
        if not ((len(x) < 6 or x[5] == 0) and x[1] == x[2] == x[3] == x[4])]
if len(bars) < 200:
    sys.exit("too few bars: %d" % len(bars))
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "candles.json")
json.dump({"symbol": "PAXGUSD", "tf": "1h", "src": "Gemini", "updated": bars[-1][0], "bars": bars},
          open(out, "w"), separators=(",", ":"))
print("candles.json:", len(bars), "bars")
