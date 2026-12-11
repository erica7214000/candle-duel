"""Build the private practice pool from the pinned joshuaxql/qlib_data snapshot."""

import argparse
import base64
import bisect
import csv
import gzip
import hashlib
import io
import json
import math
from pathlib import Path
import struct
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parent
FIELDS = ("open", "high", "low", "close", "volume", "factor")
PREFIXES = {"SSE": ("600", "601", "603", "605", "688", "689"),
            "SZSE": ("000", "001", "002", "003", "300", "301")}
MIN_ROWS = 71
WINDOW = 150


def read_series(archive, ticker, field):
    filename = f"cn_data/features/{ticker}/{field}.day.bin"
    raw = archive.read(filename)
    start, *values = struct.unpack(f"<{len(raw) // 4}f", raw)
    return int(start), values


def history(archive, days, ticker):
    try:
        series = [read_series(archive, ticker, field) for field in FIELDS]
    except KeyError:
        return []
    start = max(index for index, _ in series)
    end = min(len(days), *(index + len(values) for index, values in series))
    raw_rows = []
    for index in range(start, end):
        values = [data[index - offset] for offset, data in series]
        if not all(math.isfinite(value) and value > 0 for value in values):
            continue
        opening, high, low, close, volume, factor = values
        if not low <= min(opening, close) <= max(opening, close) <= high:
            continue
        raw_rows.append((days[index], opening, high, low, close, volume, factor))
    if len(raw_rows) < MIN_ROWS:
        return []

    # The snapshot stores unadjusted prices, cumulative adjustment factors and volume in lots.
    anchor_factor = raw_rows[-1][-1]
    rows = [
        [day, *(round(price * factor / anchor_factor, 3) for price in (opening, high, low, close)), round(volume * 100)]
        for day, opening, high, low, close, volume, factor in raw_rows
    ]
    return [row for row in rows if row[3] > 0 and row[5] > 0]


def choose_window(rows, ticker):
    if len(rows) <= WINDOW:
        return rows
    earliest = bisect.bisect_left([row[0] for row in rows], "2018-01-01")
    latest = len(rows) - WINDOW
    earliest = min(earliest, latest)
    number = int.from_bytes(hashlib.sha256(ticker.encode()).digest()[:8], "big")
    start = earliest + number % (latest - earliest + 1)
    return rows[start:start + WINDOW]


def build_pool(input_path):
    legacy = json.loads((ROOT / "data/stocks/names.json").read_text())
    pack = []
    skipped = 0
    delisted = 0
    with ZipFile(input_path) as archive:
        days = archive.read("cn_data/calendars/day.txt").decode().splitlines()
        stock_rows = csv.DictReader(io.StringIO(archive.read("cn_data/stock_basic.csv").decode("utf-8-sig")))
        for entry in sorted(stock_rows, key=lambda row: row["symbol"]):
            ticker, symbol, name = (entry[key] for key in ("ts_code", "symbol", "name"))
            if symbol in legacy or not symbol.startswith(PREFIXES.get(entry["exchange"], ())):
                continue
            rows = choose_window(history(archive, days, ticker), ticker)
            if len(rows) < MIN_ROWS:
                skipped += 1
                continue
            payload = gzip.compress(json.dumps(rows, separators=(",", ":")).encode(), compresslevel=6, mtime=0)
            pack.append([symbol, name, base64.b64encode(payload).decode()])
            delisted += entry["list_status"] == "D"
    symbols = [entry[0] for entry in pack]
    if not pack or len(symbols) != len(set(symbols)):
        raise ValueError("Stock snapshot is empty or contains duplicate symbols")
    print(f"New symbols: {len(pack)}, including {delisted} delisted. Insufficient history: {skipped}.")
    return pack


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path, help="Path to qlib_data cn_data.zip at revision ee0fa6b")
    args = parser.parse_args()
    stocks = build_pool(args.snapshot)
    output = ROOT / "data/expanded-stocks.json"
    pending = output.with_suffix(".json.tmp")
    pending.write_text("[\n" + ",\n".join(json.dumps(stock, ensure_ascii=False, separators=(",", ":")) for stock in stocks) + "\n]\n", encoding="utf-8")
    pending.replace(output)
