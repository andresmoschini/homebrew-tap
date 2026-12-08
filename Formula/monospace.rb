class Monospace < Formula
  desc "Interactive terminal editor for ASCII and Unicode box-drawing diagrams"
  homepage "https://andresmoschini.github.io/monospace/"
  # No `version`: Homebrew reads it from the url, and `brew audit --strict` refuses a version line
  # that repeats what it can scan. The release tag is the one place the version is written.
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.6/monospace-v0.1.6-aarch64-apple-darwin.tar.gz"
      sha256 "b49b5054138b384b60b7360d3abc893af76bea7db3c3ae55d75da2b7744a521d"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.6/monospace-v0.1.6-x86_64-apple-darwin.tar.gz"
      sha256 "4af3f50bd5fe478b8db7a55b4e712df233a11a39e3d71bea8a82a4529cecced7"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.6/monospace-v0.1.6-aarch64-unknown-linux-gnu.tar.gz"
      sha256 "36ad23c77995097e183ad849b4dccb6b38bde4f0fef47e7ec83276b48f50fc60"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.6/monospace-v0.1.6-x86_64-unknown-linux-gnu.tar.gz"
      sha256 "dfd729c54c979b4199a0d26aa4e5646081c9ce066e18ce52f7702dcf5032dd52"
    end
  end

  # The archive holds a single `monospace-v<version>-<target>/` directory, which Homebrew unwraps,
  # so the binary sits at the archive root by the time this runs.
  def install
    bin.install "monospace"
  end

  test do
    # The binary takes `usage: monospace [path]` and has no `--version` flag: its version is only
    # drawn in the running interface. An extra argument is rejected before the terminal is taken,
    # which makes this a non-interactive check of the argument parsing and the usage text.
    assert_match "usage: monospace [path]",
                 shell_output("#{bin}/monospace first-argument second-argument 2>&1", 1)
  end
end
