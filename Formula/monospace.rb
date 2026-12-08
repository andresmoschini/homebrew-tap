class Monospace < Formula
  desc "Interactive terminal editor for ASCII and Unicode box-drawing diagrams"
  homepage "https://andresmoschini.github.io/monospace/"
  # No `version`: Homebrew reads it from the url, and `brew audit --strict` refuses a version line
  # that repeats what it can scan. The release tag is the one place the version is written.
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.7/monospace-v0.1.7-aarch64-apple-darwin.tar.gz"
      sha256 "3961f2d920292d61adcee44b480c6e30faa277aa7659e7707bee37189567e503"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.7/monospace-v0.1.7-x86_64-apple-darwin.tar.gz"
      sha256 "cb047880ca8117060b66e1b83ed7bb46577cf9f08bb90f2f8ecdf0daecf73d44"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.7/monospace-v0.1.7-aarch64-unknown-linux-gnu.tar.gz"
      sha256 "bbe3c124f62c5738105d036acb60aee784488fed871db0b88eb2ae0ab6235db8"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.7/monospace-v0.1.7-x86_64-unknown-linux-gnu.tar.gz"
      sha256 "5af00f7443062d8cb4002d93f4ac6ae6bbcc2e6aa83d66d0ba39dbe7233b54bc"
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
