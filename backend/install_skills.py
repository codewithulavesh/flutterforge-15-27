"""Install pinned local skill data without running third-party setup scripts."""
import json
import subprocess

from flutterforge.local_skills import REPOS, ROOT, extract


def main():
    ROOT.mkdir(parents=True, exist_ok=True)
    for key, (repo, commit) in REPOS.items():
        checkout = ROOT / repo.split("/")[1]
        url = f"https://github.com/{repo}.git"
        if not checkout.exists():
            subprocess.run(["git", "clone", "--no-checkout", "--depth=1", url, str(checkout)], check=True)
        def git(*args, directory=checkout):
            return subprocess.check_output(["git", "-C", str(directory), *args]).decode()
        if git("remote", "get-url", "origin").strip() != url:
            raise ValueError(f"Unexpected origin for {checkout.name}")
        if git("rev-parse", "HEAD").strip() != commit:
            git("fetch", "--depth=1", url, commit)
        data = extract(key, lambda path, rev=commit, reader=git: reader("show", f"{rev}:{path}"))
        if not all(data.values()):
            raise ValueError(f"Empty skill index for {key}")
        target = ROOT / f"{key}.json"
        temp = target.with_suffix(".tmp")
        temp.write_text(json.dumps({"commit": commit, "data": data}, ensure_ascii=False), encoding="utf8")
        temp.replace(target)
        print(key, commit[:12], target.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
