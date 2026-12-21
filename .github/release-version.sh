#!/usr/bin/env bash
# Prints version=<image tag> and commit=<sha> for the image workflow, ready for $GITHUB_OUTPUT.
#   none    the checked-out commit, named by git describe
#   alpha   the checked-out commit as the next alpha: v0.1.0-alpha.1, -alpha.2, ...; after v0.1.0, v0.2.0-alpha.1
#   stable  the commit of the newest alpha, under that alpha's version without the suffix, once it is in main
set -euo pipefail

case ${1:-} in
none)
	echo "version=$(git describe --tags --always --dirty)"
	echo "commit=$(git rev-parse HEAD)"
	;;
alpha)
	stable=$(git tag --list 'v[0-9]*.[0-9]*.[0-9]*' | grep -v -- - | sort -V | tail -n 1 || true)
	alpha=$(git tag --list 'v[0-9]*.[0-9]*.[0-9]*-alpha.[0-9]*' | sort -V | tail -n 1)
	base=${alpha%-alpha.*}
	if [ -n "$alpha" ] && [ "$base" != "$stable" ] && [ "$(printf '%s\n' "$base" "$stable" | sort -V | tail -n 1)" = "$base" ]; then
		echo "version=${base#v}-alpha.$((${alpha##*.} + 1))"
	elif [ -n "$stable" ]; then
		IFS=. read -r major minor _ <<<"${stable#v}"
		echo "version=$major.$((minor + 1)).0-alpha.1"
	else
		echo "version=0.1.0-alpha.1"
	fi
	echo "commit=$(git rev-parse HEAD)"
	;;
stable)
	alpha=$(git tag --list 'v[0-9]*.[0-9]*.[0-9]*-alpha.[0-9]*' | sort -V | tail -n 1)
	base=${alpha%-alpha.*}
	if [ -z "$alpha" ] || git rev-parse --quiet --verify "refs/tags/$base" >/dev/null; then
		echo "no alpha newer than the last stable release: publish an alpha and test it first" >&2
		exit 1
	fi
	commit=$(git rev-list -n 1 "$alpha")
	# Only what reached main through review becomes stable.
	if ! git merge-base --is-ancestor "$commit" origin/main; then
		echo "$alpha is not in main: merge it, publish a new alpha from main and test that" >&2
		exit 1
	fi
	echo "version=${base#v}"
	echo "commit=$commit"
	;;
*)
	echo "usage: $0 none|alpha|stable" >&2
	exit 2
	;;
esac
