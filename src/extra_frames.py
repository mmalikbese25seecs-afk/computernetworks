"""Additional validation videos absent from the 136-photo browser pilot."""
import csv, os, json, zipfile
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import demo_data as demo

data = Path(os.environ.get("DATA_DIR", demo.root))
out = Path(__file__).resolve().parents[1] / "runs" / "extra"
videos = {"DJI_0064.MP4", "DJI_0038.MP4", "DJI_0065.MP4", "DJI_0041.MP4"}


# Read a saved annotation file, even if it arrived as a ZIP.
def read(split):
    path = data / (split + ".json")
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as archive:
            return json.loads(archive.read("instances_" + split + ".json"))
    return json.loads(path.read_bytes())


# Check the four video names against the pilot before fetching their 23 photos.
def main():
    demo.root = out
    for folder in ("images", "labels"):
        (out / folder / "val").mkdir(parents=True, exist_ok=True)
    for split in ("train", "val"):
        meta = read(split)
        for image in meta["images"]:
            if image.get("source", {}).get("video") in videos:
                for group in (split, "dev"):
                    if (data / "images" / group / image["file_name"]).exists():
                        raise ValueError("Source overlaps the local pilot")
    # The last file read was val. Pick the 23 photos from those four videos.
    jobs = []
    for image in meta["images"]:
        if image.get("source", {}).get("video") in videos:
            boxes = [(a["category_id"]-1, *a["bbox"]) for a in meta["annotations"]
                     if a["image_id"] == image["id"] and 1 <= a["category_id"] <= 5 and a["area"] > 0]
            jobs.append(("val", image, boxes))
    assert len(jobs) == 23
    with ThreadPoolExecutor(4) as pool, (out / "videos.csv").open("w", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(["name", "video", "saved"])
        saved = 0
        for (_, image, _), success in zip(jobs, pool.map(demo.fetch, jobs)):
            writer.writerow([image["file_name"], image["source"]["video"], int(success)])
            saved += success
    print(saved, "of", len(jobs), "extra images")
    if saved != len(jobs):
        raise SystemExit("Incomplete download. Retry before including the new split.")


if __name__ == "__main__":
    main()
